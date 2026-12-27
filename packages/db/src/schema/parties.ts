import { sql } from "drizzle-orm";
import { check, foreignKey, index, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  count,
  flag,
  enumCheck,
  enumType,
  id,
  json,
  label,
  labelList,
  money,
  newId,
  nowIso,
  table,
  tsString,
} from "./columns.js";
import { persons } from "./identity/persons.js";
import { diningTables } from "./dining-tables.js";

export const partyState = enumType(["open", "closed"]);

/**
 * One seated party, from seating until its table is finished: it holds the party's tab, every bill
 * split from it (`working_orders.party_id`) and the tables it sits at (`party_tables`).
 */
export const parties = table(
  "parties",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    guestCount: count("guest_count"),
    state: partyState("state").notNull().default("open"),
    openedAt: tsString("opened_at").notNull().$defaultFn(nowIso),
    openedBy: id("opened_by"),
    openedByCustomer: flag("opened_by_customer").notNull().default(false),
    // Set by `closeParty`, or by a merge that closes it.
    closedAt: tsString("closed_at"),
    closedBy: id("closed_by"),
    closedAtDayClose: flag("closed_at_day_close").notNull().default(false),
    mergedIntoPartyId: id("merged_into_party_id"),
    satDownAt: tsString("sat_down_at"),
    allergyJobAt: tsString("allergy_job_at"),
    billRequestedAt: tsString("bill_requested_at"),
    noOrderSnoozedUntil: tsString("no_order_snoozed_until"),
    quietActivityAt: tsString("quiet_activity_at"),
    quietSettledAt: tsString("quiet_settled_at"),
    quietSnoozedUntil: tsString("quiet_snoozed_until"),
    name: label("name"),
    revision: count("revision").notNull().default(0),
    lastBillNumber: count("last_bill_number").notNull().default(0),
    tableNames: labelList("table_names"),
    tableJoins: json<{ tableId: string; joinedAt: string; joinNumber: number }[]>("table_joins"),
    allergyAnswer: enumType(["none", "allergies"])("allergy_answer"),
    allergyAnsweredByCustomer: flag("allergy_answered_by_customer").notNull().default(false),
    allergyAnsweredBy: id("allergy_answered_by"),
    allergyAnsweredAt: tsString("allergy_answered_at"),
  },
  (t) => [
    check("parties_opener_ck", sql`(${t.openedBy} is null) = ${t.openedByCustomer}`),
    foreignKey({
      columns: [t.mergedIntoPartyId],
      foreignColumns: [t.id],
      name: "parties_merged_into_fk",
    }),
    foreignKey({
      columns: [t.openedBy],
      foreignColumns: [persons.id],
      name: "parties_opened_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.closedBy],
      foreignColumns: [persons.id],
      name: "parties_closed_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.allergyAnsweredBy],
      foreignColumns: [persons.id],
      name: "parties_allergy_answered_by_fk",
    }).onDelete("restrict"),
    check("parties_allergy_answer_ck", enumCheck(t.allergyAnswer)),
    check(
      "parties_allergy_answered_ck",
      sql`(${t.allergyAnswer} is null and ${t.allergyAnsweredBy} is null and ${t.allergyAnsweredAt} is null and ${t.allergyAnsweredByCustomer} = 0)
          or (${t.allergyAnswer} is not null and ${t.allergyAnsweredAt} is not null
              and ${t.allergyAnsweredByCustomer} = (${t.allergyAnsweredBy} is null))`,
    ),
    index("parties_merged_into_idx").on(t.mergedIntoPartyId),
    check("parties_state_ck", enumCheck(t.state)),
    check("parties_guest_count_ck", sql`${t.guestCount} is null or ${t.guestCount} >= 1`),
    check("parties_closed_at_ck", sql`(${t.state} = 'open') = (${t.closedAt} is null)`),
    check(
      "parties_merged_into_ck",
      sql`${t.mergedIntoPartyId} is null or (${t.mergedIntoPartyId} <> ${t.id} and ${t.state} = 'closed')`,
    ),
  ],
);

/**
 * Which tables a party sits at. `left_at` is null while the table belongs to the party, and the
 * partial unique index allows one such row per table, so a table joined to a party is protected
 * from a second seating exactly as the first table seated is.
 */
export const partyTables = table(
  "party_tables",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    partyId: id("party_id").notNull(),
    tableId: id("table_id").notNull(),
    joinNumber: count("join_number").notNull().default(0),
    joinedAt: tsString("joined_at").notNull().$defaultFn(nowIso),
    leftAt: tsString("left_at"),
  },
  (t) => [
    foreignKey({
      columns: [t.partyId],
      foreignColumns: [parties.id],
      name: "party_tables_party_fk",
    }),
    foreignKey({
      columns: [t.tableId],
      foreignColumns: [diningTables.id],
      name: "party_tables_table_fk",
    }),
    uniqueIndex("party_tables_active_table_uq")
      .on(t.tableId)
      .where(sql`${t.leftAt} is null`),
    index("party_tables_party_idx").on(t.partyId),
  ],
);

export const serviceCommandScope = enumType(["party", "bill", "guest"]);

/**
 * Guest retries share one scope because the first send may create the party.
 */
export const serviceCommands = table(
  "service_commands",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    scopeKind: serviceCommandScope("scope_kind").notNull(),
    scopeId: id("scope_id").notNull(),
    submissionId: label("submission_id").notNull(),
    kind: label("kind").notNull(),
    fingerprint: label("fingerprint").notNull(),
    // Wrapped, so a command that returned nothing replays as nothing rather than as null.
    result: json<{ value?: unknown; madeHere?: string[] }>("result").notNull(),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    unique("service_commands_scope_submission_key").on(t.scopeKind, t.scopeId, t.submissionId),
    check("service_commands_scope_kind_ck", enumCheck(t.scopeKind)),
  ],
);

export interface GuestTableVisit {
  generation: number;
  tableId: string;
  partyId: string | null;
  phoneId: string;
  openedAt: number;
  joinCount: number;
  departureNumber: number;
}

export const guestTableOrders = table(
  "guest_table_orders",
  {
    submissionId: label("submission_id").primaryKey(),
    tableId: id("table_id").notNull(),
    dishes: count("dishes").notNull(),
    cents: money("cents").notNull(),
    sentAt: tsString("sent_at"),
    acceptedBillId: id("accepted_bill_id"),
    phoneId: label("phone_id").notNull(),
    reason: label("reason"),
    pending: json<{
      approved?: true;
      groups?: { keys: string[]; cents: number }[];
      beforeGrouping?: [string, number][];
      unavailable?: {
        name: string;
        quantity: number;
        unitName?: Record<string, string>;
        hardwareUnit?: import("@waitron/shared").HardwareUnit;
      }[];
      details: {
        arrivedAt: string;
        reasons: string[];
        previous: { dishes: number; cents: number };
        guests: number | null;
        allergies: string[] | null;
        lines: {
          name: string;
          setMenuName?: string;
          variant: string | null;
          unitName?: Record<string, string>;
          hardwareUnit?: import("@waitron/shared").HardwareUnit;
          quantity: number;
          price: string | null;
          options: string[];
          extras: { name: string; quantity: number }[];
          allergens: import("@waitron/shared").AllergenMap;
        }[];
      };
      visit: GuestTableVisit;
      body: Record<string, unknown>;
      partyId: string | null;
    }>("pending"),
  },
  (t) => [
    foreignKey({
      columns: [t.tableId],
      foreignColumns: [diningTables.id],
      name: "guest_table_orders_table_fk",
    }).onDelete("cascade"),
    index("guest_table_orders_recent_idx").on(t.tableId, t.sentAt),
  ],
);
