import type {
  Decimal,
  HardwareUnit,
  OptionSnapshot,
  SaleLineClassification,
} from "@waitron/shared";

/** One line of a sale as the caller hands it in. Declared here, apart from `record-sale.ts`, so a
 * browser consumer can name the type without its program gaining that file's database imports. */
export interface RecordSaleLine {
  lineNo: number;
  /** The staff-facing product name, frozen onto the line at add time. Never a menu reference. */
  name: string;
  /** locale -> text, snapshotted at line-add time. Never a menu reference. */
  descriptions: Record<string, string>;
  /** Unit label and accepted precision frozen when the item was selected. */
  unitName?: Record<string, string> | null;
  unitPrecision?: number | null;
  hardwareUnit?: HardwareUnit | null;
  quantity: string;
  /** Physical amount bought by one stored unit price; absent for ordinary one-unit lines. */
  priceQuantity?: string;
  unitPrice: string;
  /** A percentage literal, e.g. "21.00" meaning 21%. `sale_lines.vat_rate` stores the same rate
   * as a count of basis points; `saleLineRows` is where the two forms meet. */
  vatRate: string;
  /** The line's tax-exclusive base, so `buildVatBreakdown` derives the tax by plain
   * multiplication rather than reversing it out of a gross price. */
  lineTotal: string;
  /** Snapshotted analytics label, copied onto `sale_lines.category`; never a menu reference. */
  category?: string | null;
  /** The `lineNo` of this line's parent dish; `null` for a top-level line. Presentation only,
   * never hashed. */
  parentLineNo?: number | null;
  /** The diner's answers to this dish's options lists, each frozen as the list's three names and
   * the chosen label's three names. Copied onto `sale_lines.option_snapshots`; presentation only,
   * never part of the fiscal hash. */
  optionSnapshots?: OptionSnapshot[];
  /** The variant's staff-facing name (the mirror of `name`); `null` when the line names no variant. */
  variantName?: string | null;
  /** The variant's customer-facing text, locale -> text (the mirror of `descriptions`), snapshotted
   * with the line; `null` when it names no variant. */
  variantDescriptions?: Record<string, string> | null;
  /** The variant's kitchen-facing name; `null` when the line names no variant. */
  variantKitchenName?: string | null;
  kitchenName?: string | null;
  /** The product sold: the variant on a variant line, the picked product on an extras line. Stored
   * as a value, never a key, and never hashed. */
  productId?: string | null;
  /** The variant's parent product; `null` on any other line. */
  parentProductId?: string | null;
  /** The menu, and its published version, the line was sold from; `null` when none. */
  menuId?: string | null;
  menuVersionId?: string | null;
  /** The line's VAT-inclusive total as a decimal string, e.g. "12.10". */
  lineGross?: string | null;
  /** VAT-inclusive line total before discounts, frozen for receipt replay. */
  listGross?: string | null;
  /** VAT-inclusive unit price per priceQuantity before any discount, frozen for receipt replay. */
  listUnitPriceGross?: string | null;
  /** The line's reporting snapshot, recorded when it was added. */
  classification?: SaleLineClassification | null;
  /** The line this corrective line reverses or adjusts. Only `recordCorrection` stores it
   * (`recordSale` stores null), and it refuses one that is neither a line of the invoice it
   * corrects nor one an earlier correction added. On a whole-invoice credit every line must name
   * one, a different one each, and be it reversed (same product, minus its quantity and line total), and
   * every invoice line must be named; on a partial correction it is optional. */
  correctsLineId?: string | null;
  /** Marks a line about an advance; every `deduction` line, and no other, names that advance's sale
   * in `deductsSaleId`. */
  advanceRole?: "payment_on_account" | "deduction" | null;
  deductsSaleId?: string | null;
  /** Marks a set menu's own line, and each dish placed in one; `null` on any other line,
   * a paid extra of a set-menu dish included. Presentation and reporting only, never hashed. */
  setMenuRole?: "set_menu" | "dish" | null;
  /** On a dish's row of a divided takeaway set menu, how much of its total is the set menu's price;
   * on the set menu's own row, minus the whole amount moved off it. Never hashed. */
  setMenuPart?: Decimal | null;
}
