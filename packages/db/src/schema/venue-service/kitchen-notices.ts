import { sql } from "drizzle-orm";
import type { KitchenAllergyBlock, KitchenNoteChange } from "@waitron/shared";
import { check, foreignKey, index } from "drizzle-orm/sqlite-core";
import {
  enumCheck,
  enumType,
  flag,
  id,
  json,
  label,
  newId,
  nowIso,
  quantity,
  table,
  tsString,
} from "../columns.js";
import { hardwareUnit } from "../hardware-unit.js";
import { kitchenStations } from "../kitchen-stations.js";
import { ticketItems } from "../ticket-items.js";
import { workingOrders } from "../orders.js";
import { kitchenAllergyBlockCheck } from "./kitchen-allergy.js";

export const kitchenNoticeKind = enumType([
  "recalled",
  "void",
  "changed",
  "moved",
  "rerouted",
  "allergy_changed",
  "allergy_removed",
]);

export const KITCHEN_NOTICE_DIRECTIONS = ["added", "removed"] as const;
const kitchenNoticeDirection = enumType(KITCHEN_NOTICE_DIRECTIONS);

/**
 * A correction to work a station already has on paper or on screen, kept until a cook acknowledges
 * it. The line is copied by value because a void deletes the line the notice describes.
 */
export const kitchenNotices = table(
  "kitchen_notices",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    stationId: id("station_id").notNull(),
    workingOrderId: id("working_order_id").notNull(),
    ticketItemId: id("ticket_item_id"),
    orderLabel: label("order_label").notNull(),
    kind: kitchenNoticeKind("kind").notNull(),
    lineName: label("line_name").notNull(),
    unitName: json<Record<string, string>>("unit_name"),
    hardwareUnit: hardwareUnit("hardware_unit"),
    /** A flag rather than the unit's id: it must still answer after the unit is deleted. */
    soldInEach: flag("sold_in_each").notNull().default(false),
    quantity: quantity("quantity").notNull(),
    note: label("note"),
    wasStarted: flag("was_started").notNull().default(false),
    /** On a `moved` notice, the MOVED slip's To text; null when the work went to the counter. */
    movedTo: label("moved_to"),
    /** On a `changed` notice, whether the quantity was added to or taken from the work. */
    direction: kitchenNoticeDirection("direction"),
    /** On a `changed` notice, the extra taken off the dish, as its kitchen paper printed it. */
    cancelledExtra: label("cancelled_extra"),
    orderNoteChange: json<KitchenNoteChange>("order_note_change"),
    allergyBlock: json<KitchenAllergyBlock>("allergy_block"),
    /** On a `rerouted` notice, the station the work now belongs to, by name as it was then. */
    reroutedTo: label("rerouted_to"),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
    acknowledgedAt: tsString("acknowledged_at"),
  },
  (t) => [
    foreignKey({
      columns: [t.stationId],
      foreignColumns: [kitchenStations.id],
      name: "kitchen_notices_station_fk",
    }),
    foreignKey({
      columns: [t.workingOrderId],
      foreignColumns: [workingOrders.id],
      name: "kitchen_notices_order_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.ticketItemId],
      foreignColumns: [ticketItems.id],
      name: "kitchen_notices_ticket_item_fk",
    }).onDelete("set null"),
    index("kitchen_notices_order_idx").on(t.workingOrderId),
    index("kitchen_notices_ticket_item_idx")
      .on(t.ticketItemId)
      .where(sql`${t.ticketItemId} is not null`),
    check(
      "kitchen_notices_ticket_item_kind_ck",
      sql`${t.kind} = 'moved' or ${t.ticketItemId} is null`,
    ),
    index("kitchen_notices_open_idx")
      .on(t.stationId, t.createdAt)
      .where(sql`${t.acknowledgedAt} is null`),
    check("kitchen_notices_kind_ck", enumCheck(t.kind)),
    check("kitchen_notices_allergy_block_ck", kitchenAllergyBlockCheck(t.allergyBlock)),
    check(
      "kitchen_notices_allergy_kind_ck",
      sql`(${t.kind} = 'allergy_changed' and ${t.allergyBlock} is not null)
        or (${t.kind} <> 'allergy_changed' and ${t.allergyBlock} is null)`,
    ),
    check(
      "kitchen_notices_allergy_options_ck",
      sql`${t.kind} not in ('allergy_changed', 'allergy_removed') or ${t.orderNoteChange} is null`,
    ),
    check("kitchen_notices_hardware_unit_ck", enumCheck(t.hardwareUnit)),
    check("kitchen_notices_quantity_ck", sql`${t.quantity} > 0`),
    check("kitchen_notices_moved_to_ck", sql`${t.kind} = 'moved' or ${t.movedTo} is null`),
    check(
      "kitchen_notices_rerouted_to_ck",
      sql`(${t.kind} = 'rerouted' and ${t.reroutedTo} is not null) or (${t.kind} <> 'rerouted' and ${t.reroutedTo} is null)`,
    ),
    check("kitchen_notices_direction_ck", enumCheck(t.direction)),
    check(
      "kitchen_notices_direction_kind_ck",
      sql`${t.kind} = 'changed' or ${t.direction} is null`,
    ),
    check(
      "kitchen_notices_cancelled_extra_kind_ck",
      sql`${t.kind} = 'changed' or ${t.cancelledExtra} is null`,
    ),
  ],
);
