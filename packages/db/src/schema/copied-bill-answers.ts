import { sql } from "drizzle-orm";
import { check, foreignKey, uniqueIndex } from "drizzle-orm/sqlite-core";
import { count, enumCheck, enumType, id, label, newId, table, tsString } from "./columns.js";
import { persons } from "./identity/persons.js";
import { workingOrders } from "./orders.js";
import { sales } from "./sales.js";

export const copiedBillAnswer = enumType(["normal", "paid_on_old_box", "sold_on_old_box"]);

/** A copied bill's answer to "Has this table paid?". */
export const copiedBillAnswers = table(
  "copied_bill_answers",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    workingOrderId: id("working_order_id").notNull(),
    billRevision: count("bill_revision").notNull(),
    answer: copiedBillAnswer("answer").notNull(),
    oldInvoiceNumber: label("old_invoice_number"),
    saleId: id("sale_id"),
    personId: id("person_id"),
    answeredAt: tsString("answered_at").notNull(),
  },
  (t) => [
    uniqueIndex("copied_bill_answers_bill_revision_key").on(t.workingOrderId, t.billRevision),
    foreignKey({
      columns: [t.workingOrderId],
      foreignColumns: [workingOrders.id],
      name: "copied_bill_answers_working_order_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.saleId],
      foreignColumns: [sales.id],
      name: "copied_bill_answers_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.personId],
      foreignColumns: [persons.id],
      name: "copied_bill_answers_person_fk",
    }).onDelete("restrict"),
    check("copied_bill_answers_answer_ck", enumCheck(t.answer)),
    check(
      "copied_bill_answers_old_invoice_ck",
      sql`case ${t.answer} when 'normal' then ${t.oldInvoiceNumber} is null and ${t.saleId} is null and ${t.personId} is not null when 'paid_on_old_box' then ${t.personId} is not null when 'sold_on_old_box' then ${t.oldInvoiceNumber} is null and ${t.saleId} is not null and ${t.personId} is null else 0 end`,
    ),
  ],
);
