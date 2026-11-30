import { sql } from "drizzle-orm";
import { check } from "drizzle-orm/sqlite-core";
import { binary, label, table } from "../columns.js";

export const mediaFonts = table(
  "media_fonts",
  {
    hash: label("hash").primaryKey(),
    name: label("name").notNull(),
    bytes: binary("bytes").notNull(),
  },
  (t) => [
    check(
      "media_fonts_hash_ck",
      sql`length(${t.hash}) = 64 and ${t.hash} not glob '*[^0-9a-f]*' and instr(${t.hash}, char(0)) = 0`,
    ),
  ],
);
