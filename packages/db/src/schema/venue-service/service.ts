import type { DepartmentReceiptConfig, ReceiptLogoRasters } from "@waitron/shared";
import { NO_ORDER_WARN_MINUTES, QUIET_WARN_MINUTES } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { check, foreignKey, uniqueIndex } from "drizzle-orm/sqlite-core";
import { mediaImages } from "../media/images.js";
import {
  count,
  enumCheck,
  flag,
  id,
  json,
  label,
  money,
  newId,
  nowIso,
  rate,
  table,
  tsString,
} from "../columns.js";
import { deviceProfiles } from "../device-profiles.js";
import { collectionNumber, dining, diningPolicy, paidWhen } from "../sale-rule-types.js";

export const departments = table(
  "departments",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    name: label("name").notNull(),
    tradingName: label("trading_name").notNull(),
    isDefault: flag("is_default").notNull().default(false),
    active: flag("active").notNull().default(true),
    noOrderWarnMinutes: count("no_order_warn_minutes").default(5),
    quietWarnMinutes: count("quiet_warn_minutes").default(20),
    needsClearing: flag("needs_clearing").notNull().default(false),
    orderDeviceIds: json<string[]>("order_device_ids"),
    phoneOrders: flag("phone_orders").notNull().default(false),
    phonePayment: flag("phone_payment").notNull().default(false),
    approveEveryOrder: flag("approve_every_order").notNull().default(false),
    approvalDishes: count("approval_dishes").notNull().default(40),
    approvalCents: money("approval_cents").notNull().default(40000),
    lateSendNeedsManager: flag("late_send_needs_manager").notNull().default(false),
    paidWhen: paidWhen("paid_when").notNull().default("prepay"),
    collectionNumber: collectionNumber("collection_number").notNull().default("none"),
    printTradingName: flag("print_trading_name").notNull().default(true),
    dining: diningPolicy("dining").notNull().default("eat_in"),
    diningStartsAs: dining("dining_starts_as").notNull().default("eat_in"),
    transferDeskProfileId: id("transfer_desk_profile_id"),
    operationDescription: label("operation_description"),
    receiptText:
      json<Omit<DepartmentReceiptConfig, "logo" | "operationDescription">>("receipt_text"),
    receiptLogoImageId: id("receipt_logo_image_id"),
    receiptLogoRasters: json<ReceiptLogoRasters>("receipt_logo_rasters"),
    receiptUpdatedAt: tsString("receipt_updated_at"),
    estimatedMarginBp: rate("estimated_margin_bp"),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    check(
      "departments_no_order_warn_minutes_ck",
      sql`${t.noOrderWarnMinutes} in (${sql.join(
        NO_ORDER_WARN_MINUTES.map((minute) => sql`${minute}`),
        sql`, `,
      )})`.inlineParams(),
    ),
    check(
      "departments_quiet_warn_minutes_ck",
      sql`${t.quietWarnMinutes} in (${sql.join(
        QUIET_WARN_MINUTES.map((minute) => sql`${minute}`),
        sql`, `,
      )})`.inlineParams(),
    ),
    check("departments_paid_when_ck", enumCheck(t.paidWhen)),
    check("departments_collection_number_ck", enumCheck(t.collectionNumber)),
    check("departments_dining_ck", enumCheck(t.dining)),
    check("departments_dining_starts_as_ck", enumCheck(t.diningStartsAs)),
    check(
      "departments_estimated_margin_ck",
      sql`${t.estimatedMarginBp} is null or (typeof(${t.estimatedMarginBp}) = 'integer' and ${t.estimatedMarginBp} between 0 and 10000)`,
    ),
    foreignKey({
      columns: [t.transferDeskProfileId],
      foreignColumns: [deviceProfiles.id],
      name: "departments_transfer_desk_profile_fk",
    }).onDelete("set null"),
    foreignKey({
      columns: [t.receiptLogoImageId],
      foreignColumns: [mediaImages.id],
      name: "departments_receipt_logo_fk",
    }).onDelete("restrict"),
    uniqueIndex("departments_name_key")
      .on(t.name)
      .where(sql`${t.active} = 1`),
    uniqueIndex("departments_one_default_key")
      .on(t.isDefault)
      .where(sql`${t.isDefault}`),
  ],
);
