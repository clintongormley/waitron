import { t } from "../i18n/t.js";

export function countOf(
  key:
    | "alerts.bell_count"
    | "folders.count"
    | "folders.product_count"
    | "folders.contents_category_count"
    | "folders.contents_product_count"
    | "folders.move_heading"
    | "folders.selected"
    | "menus.section_count"
    | "menus.delete_sections_heading"
    | "menus.delete_sections_note"
    | "product.variant_count"
    | "product.marked_available"
    | "product.marked_unavailable"
    | "product.unavailable_count"
    | "courses.product_count"
    | "kitchen.delete_course_products"
    | "kitchen.delete_course_set_menu_lines"
    | "appearance.hard_to_read_count"
    | "appearance.colour_count"
    | "appearance.text_size_count"
    | "invoice_customer.bookings"
    | "invoice_customer.count"
    | "invoice_customer.results"
    | "overview.overdue_count",
  count: number,
): string {
  return t(count === 1 ? `${key}_one` : key).replace("{count}", String(count));
}
