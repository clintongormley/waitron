// Weaker than its name. It knows an actor column only by its name: ACTOR_COLUMN's first half
// matches the usual spellings, and the three explicit names (credited_to, owner_id, editor_id)
// were found by reading each `*_id`/`*_to` column's schema comment and the A664 audit (plan
// decision 2), so a person column under any other name is missed until someone reads it. It reads
// `@waitron/db`'s core schema alone: the tables its root exports less those of the module folders
// in MODULE_SCHEMAS, and, for the tables the root does not export, the newest core drizzle
// snapshot's columns. The adjustments module's actor columns are classified by
// packages/adjustments/src/personal-data.coverage.test.ts and payments' by
// packages/payments/src/personal-data.coverage.test.ts. Menu and Bookings have their own guards
// at packages/menu/src/personal-data.coverage.test.ts and
// packages/bookings/src/personal-data.coverage.test.ts. The remaining modules are in the backlog.
// And it proves a column was classified, not that the actions part honours the classification
// (personal-data-actions.test.ts does that).
import { readFileSync, readdirSync } from "node:fs";
import * as db from "@waitron/db";
import * as adjustmentsSchema from "@waitron/db/schema/adjustments.js";
import * as menuSchema from "@waitron/db/schema/menu.js";
import * as credentialsSchema from "@waitron/db/schema/credentials.js";
import * as handoverSchema from "@waitron/db/schema/handover.js";
import * as identitySchema from "@waitron/db/schema/identity.js";
import * as mediaSchema from "@waitron/db/schema/media.js";
import * as venueServiceSchema from "@waitron/db/schema/venue-service.js";
import { is } from "drizzle-orm";
import { SQLiteTable, getTableConfig } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";

const ACTOR_COLUMN =
  /(^|_)(person_id|person|by|operator_id|actor_id)$|^(credited_to|owner_id|editor_id)$/;

const READ = [
  "master_keys.made_by",
  "deferred_closures.actor_id",
  "copied_bill_answers.person_id",
  "unpaid_departures.authorized_by",
  "unpaid_departures.recorded_by",
  "bill_reopenings.authorized_by",
  "bill_reopenings.closed_by",
  "bill_reopenings.reopened_by",
  "sale_voids.voided_by",
  "refunds.requested_by",
  "refunds.authorized_by",
  "refunds.attested_by",
  "refunds.reviewed_by",
  "drawer_opens.person_id",
  "drawer_opens.authorized_by",
  "receipt_reprints.person_id",
  "drawer_entries.person_id",
  "waiter_floats.person_id",
  "bill_payments.requested_by",
  "bill_payments.attested_by",
  "line_service_cancellations.actor_id",
  "order_amendments.actor_id",
  "order_events.actor_id",
  "order_events.from_person",
  "order_events.to_person",
  "order_groups.fired_by",
  "order_groups.submitted_by",
  "parties.allergy_answered_by",
  "parties.closed_by",
  "parties.opened_by",
  "ticket_item_moves.moved_by_person_id",
  "working_order_lines.late_confirmed_by",
  // personal-data-service-actions.test.ts checks the two roles independently.
  "working_orders.parked_by",
  "working_orders.allergy_answered_by",
  "working_orders.editor_id",
  "incidents.acknowledged_by",
  // The workforce part reads attendance reminders.
  "outgoing_mail.person_id",
  "outgoing_mail.requested_by",
  "activity_log.person_id",
  "order_drafts.owner_id",
  "print_jobs.handed_over_by",
  "settings.updated_by",
  "working_order_lines.credited_to",
];

const NOT_YET_REASON =
  'not in the download yet: backlog, The rest of "who did what" in the download';

const NOT_YET: Record<string, string> = Object.fromEntries(
  [
    "advance_outcomes.recorded_by",
    "bill_kept_tips.kept_by",
    "bill_payments.reader_chosen_by",
    "device_invoice_save_operations.person_id",
    "document_delivery_requests.person_id",
    "document_page_reprints.person_id",
    "invoice_corrections.authorized_by",
    "invoice_corrections.ended_by",
    "invoice_corrections.requested_by",
    "invoice_deliveries.person_id",
    "invoice_pdf_downloads.person_id",
    "sales.authorized_by",
    "sales.operator_id",
    "waiter_floats.counted_by",
  ].map((column) => [column, NOT_YET_REASON]),
);

const NOT_A_PERSON: Record<string, string> = {
  "print_jobs.claimed_by": "the claiming print agent's id",
  "refunds.receipt_by": "print or email",
};

const COLUMNS: Record<string, { readonly in: string[]; readonly out: string[] }> = {
  sale_voids: {
    in: ["sale_id", "voided_at", "voided_by"],
    out: ["id", "reason"],
  },
  refunds: {
    in: [
      "sale_id",
      "bill_payment_id",
      "applied_amount",
      "tip_amount",
      "method",
      "state",
      "created_at",
      "requested_by",
      "authorized_by",
      "attested_by",
      "reviewed_by",
    ],
    out: [
      "id",
      "kept_tip_amount", // Already included in tip_amount.
      "tender_id",
      "submission_id",
      "fingerprint",
      "reason",
      "note",
      "attestation_note",
      "review_note",
      "reviewed_at",
      "source",
      "device_id",
      "node_id",
      "manual",
      "provider",
      "provider_payment_ref",
      "completed_at",
      "failed_at",
      "sent_at",
      "send_count",
      "counted",
      "last_lookup_answer",
      "late_refund_of",
      "refs_before_send",
      "provider_refund_ref",
      "provider_status",
      "last_lookup_at",
      "next_retry_at",
      "drawer_opened_at",
      "receipt_by",
      "receipt_to", // The guest's address, as `bill_payments.receipt_email`.
    ],
  },
  drawer_opens: {
    in: [
      "reason",
      "opened_at",
      "sale_id",
      "bill_payment_id",
      "via_override",
      "person_id",
      "authorized_by",
    ],
    out: ["id", "device_id", "printer_id", "tender_refund_id"],
  },
  drawer_entries: {
    in: ["id", "person_id", "kind", "recorded_at", "amount"],
    out: [
      "printer_id",
      "node_id",
      "sequence",
      "device_id",
      "advance_sale_id",
      "bill_payment_id",
      "refund_id",
      "first_count_id",
      "waiter_float_id",
      "facts",
    ],
  },
  bill_payments: {
    in: [
      "id",
      "working_order_id",
      "method",
      "applied",
      "held",
      "tip",
      "state",
      "created_at",
      "requested_by",
      "attested_by",
      "received_at",
      "failed_at",
    ],
    out: [
      "submission_id",
      "phone_id",
      "fingerprint",
      "kind",
      "share_of",
      "tendered",
      "remaining_after",
      "reader_choice",
      "reader_chosen_by",
      "reader_chosen_at",
      "reader_checked_at",
      "source",
      "device_id",
      "attestation_note",
      "receipt_email",
      "own_receipt",
      "waiter_float_id",
      "invoice_type",
      "recipient_tax_id",
      "recipient_legal_name",
      "recipient_address",
      "recipient_country_code",
      "recipient_identifier_type",
      "recipient_identifier_country_code",
      "invoice_delivery",
      "received_after_row",
    ],
  },
  waiter_floats: {
    in: [
      "id",
      "person_id",
      "opened_at",
      "settled_at",
      "first_count",
      "recount",
      "expected_at_settlement",
    ],
    out: ["settlement_drawer_id", "counted_by"],
  },
  receipt_reprints: {
    in: ["id", "sale_id", "person_id", "requested_at"],
    out: ["print_job_id"],
  },
};

const ROOT_UNEXPORTED = ["change_log", "node_membership"];

// Module tables the root also exports; the core migration set creates them with the rest.
const MODULE_SCHEMAS = [
  adjustmentsSchema,
  menuSchema,
  credentialsSchema,
  handoverSchema,
  identitySchema,
  mediaSchema,
  venueServiceSchema,
];
const moduleTables = new Set<unknown>(MODULE_SCHEMAS.flatMap((schema) => Object.values(schema)));
const moduleTableNames = new Set(
  [...moduleTables].flatMap((value) =>
    is(value, SQLiteTable) ? [getTableConfig(value).name] : [],
  ),
);

const tables = Object.values(db).flatMap((value) =>
  is(value, SQLiteTable) && !moduleTables.has(value) ? [getTableConfig(value)] : [],
);

function newestSnapshot(): { name: string; columns: string[] }[] {
  const meta = new URL("../../../packages/db/drizzle/meta/", import.meta.url);
  const newest = readdirSync(meta)
    .filter((name) => /^\d+_snapshot\.json$/.test(name))
    .sort()
    .at(-1)!;
  const snapshot = JSON.parse(readFileSync(new URL(newest, meta), "utf8")) as {
    tables: Record<string, { name: string; columns: Record<string, { name: string }> }>;
  };
  return Object.values(snapshot.tables).map((table) => ({
    name: table.name,
    columns: Object.values(table.columns).map((column) => column.name),
  }));
}

describe("actions personal-data classification", () => {
  it("classifies every actor column in the core schema exactly once", () => {
    const actorColumns = tables.flatMap((config) =>
      config.columns
        .filter((column) => ACTOR_COLUMN.test(column.name))
        .map((column) => `${config.name}.${column.name}`),
    );
    const lists = [READ, Object.keys(NOT_YET), Object.keys(NOT_A_PERSON)];
    const classified = lists.flat();
    expect(classified.filter((column, index) => classified.indexOf(column) !== index)).toEqual([]);
    expect(actorColumns.sort()).toEqual(classified.sort());
  });

  it("walks every table of the newest core snapshot the root exports", () => {
    const walked = tables.map((config) => config.name).sort();
    const expected = newestSnapshot()
      .map((table) => table.name)
      .filter((name) => !ROOT_UNEXPORTED.includes(name) && !moduleTableNames.has(name))
      .sort();
    expect(walked).toEqual(expected);
  });

  it("finds no actor column in the tables the root does not export", () => {
    const unexported = newestSnapshot().filter((table) => ROOT_UNEXPORTED.includes(table.name));
    expect(unexported.map((table) => table.name).sort()).toEqual([...ROOT_UNEXPORTED].sort());
    expect(
      unexported.flatMap((table) =>
        table.columns
          .filter((column) => ACTOR_COLUMN.test(column))
          .map((column) => `${table.name}.${column}`),
      ),
    ).toEqual([]);
  });

  it.each(Object.keys(COLUMNS))("classifies every column of %s exactly once", (name) => {
    const config = tables.find((table) => table.name === name);
    expect(config).toBeDefined();
    const { in: included, out: excluded } = COLUMNS[name]!;
    expect(included.filter((column) => excluded.includes(column))).toEqual([]);
    expect(config!.columns.map((c) => c.name).sort()).toEqual([...included, ...excluded].sort());
  });
});
