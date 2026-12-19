import "./errors.js";
import { AppError } from "@waitron/shared";
import { checkThemeName, isUploadedTypeface, readThemeDocument } from "@waitron/ui-core/theme";
import { printableLogoRasters } from "./logo-rasters.js";
import { isPlainObject } from "./validate.js";

type Tables = Readonly<Record<string, readonly Record<string, unknown>[]>>;

const refuse: (column: string) => never = (column) => {
  throw new AppError("setup.request_invalid", { field: `custom_themes.${column}` });
};

/** Whether an object in `text`, which must already parse as JSON, names one key twice. */
function repeatsAKey(text: string): boolean {
  const open: (Set<string> | null)[] = [];
  for (let at = 0; at < text.length; at++) {
    const ch = text[at];
    if (ch === "{") open.push(new Set());
    else if (ch === "[") open.push(null);
    else if (ch === "}" || ch === "]") open.pop();
    else if (ch === '"') {
      const start = at;
      for (at++; text[at] !== '"'; at++) if (text[at] === "\\") at++;
      let next = at + 1;
      while (" \t\r\n".includes(text[next]!)) next++;
      const keys = open.at(-1);
      if (keys && text[next] === ":") {
        const key = JSON.parse(text.slice(start, at + 1)) as string;
        if (keys.has(key)) return true;
        keys.add(key);
      }
    }
  }
  return false;
}

// The JS reader and SQLite's raster reader must agree on which value a key names.
function parsedTheme(text: unknown): unknown {
  if (typeof text !== "string") return refuse("theme");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return refuse("theme");
  }
  if (repeatsAKey(text)) refuse("theme");
  return parsed;
}

function checkTheme(
  row: Readonly<Record<string, unknown>>,
  carried: ReadonlySet<unknown>,
  fonts: ReadonlySet<unknown>,
): void {
  const value = parsedTheme(row.theme);
  if (!isPlainObject(value) || "logo" in value) refuse("theme");
  const { printedLogo, ...document } = value;
  const light = row.logo_light_image;
  const dark = row.logo_dark_image;
  if (light === null && dark !== null) refuse("theme");
  const logo = light === null ? null : { light, ...(dark === null ? {} : { dark }) };
  const read = readThemeDocument({ ...document, logo });
  if (!read.ok) refuse("theme");
  const family = read.choices.text.family;
  if (isUploadedTypeface(family) && !fonts.has(family.slice(5))) refuse("theme");
  if (read.choices.logo === null) {
    if (printedLogo !== undefined) refuse("theme");
    return;
  }
  if (!carried.has(light) || (dark !== null && !carried.has(dark))) refuse("theme");
  if (!printableLogoRasters(printedLogo)) refuse("theme");
}

function checkRow(
  row: Readonly<Record<string, unknown>>,
  carried: ReadonlySet<unknown>,
  fonts: ReadonlySet<unknown>,
): void {
  const name = typeof row.name === "string" ? checkThemeName(row.name) : null;
  if (name === null || !name.ok || name.name !== row.name) refuse("name");
  if (row.name_key !== name.key) refuse("name_key");
  if (row.in_use !== null && row.in_use !== 1) refuse("in_use");
  checkTheme(row, carried, fonts);
}

export function validateThemeConfiguration(tables: Tables): void {
  const rows = tables.custom_themes ?? [];
  const carried = new Set((tables.media_images ?? []).map((image) => image.filename));
  const fonts = new Set((tables.media_fonts ?? []).map((font) => font.hash));
  for (const row of rows) checkRow(row, carried, fonts);
  if (rows.filter((row) => row.in_use === 1).length > 1) refuse("in_use");
  if (new Set(rows.map((row) => row.name_key)).size !== rows.length) refuse("name_key");
}
