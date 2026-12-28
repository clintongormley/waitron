import { id, label, table } from "./columns.js";
import { printers } from "./printers.js";
import { sales } from "./sales.js";

export const advancePlaces = table("advance_places", {
  advanceSaleId: id("advance_sale_id")
    .primaryKey()
    .references(() => sales.id, { onDelete: "restrict" }),
  note: label("note"),
  // A null printer means the money stayed outside Waitron.
  printerId: id("printer_id").references(() => printers.id, { onDelete: "restrict" }),
});
