/**
 * Data holds no person's name, email, telephone, tax number or guest health detail: A980's design erases
 * people by anonymising persons, while these rows cannot change. Readers resolve names now.
 * People appear as the actor, a person subject, or an id in a declared personFields entry (dv17).
 * The taxpayer's legal name is the sole exception (vb2): it is already kept in fiscal records
 * and does not name a persons row that A980 anonymises.
 *
 * Older rows must satisfy a kind's data shape: add an optional field or a new kind.
 * Ids inside data have no database key and may outlive their target; product logic never decides
 * from this log. State each kind's additional privacy rules beside its data declaration.
 */
export interface ActivityKindData {
  /** person_id is the person signing in. */
  readonly "dashboard.signed_in": {
    readonly method: "password" | "passkey" | "google" | "invitation" | "setup";
  };
  /** person_id identifies the person whose request ended the sign-in, or null for a terminal break-glass reset. */
  readonly "dashboard.signed_out": {
    readonly reason:
      | "signed_out"
      | "operation_finished"
      | "password_changed"
      | "account_action_completed"
      | "access_removed"
      | "break_glass";
  };
  readonly "photo.deleted": {
    readonly filename: string;
    readonly names: Readonly<Record<string, string>>;
  };
  readonly "menu_edition.rescheduled": { readonly from: string; readonly to: string };
  readonly "menu.deleted": { readonly name: string };
  readonly "product.deleted": { readonly name: string; readonly variantIds: readonly string[] };
  readonly "product.takeaway_vat_corrected": {
    readonly from: string;
    readonly rate: string;
    readonly recordingId: string;
  };
  readonly "backup.master_key_checked": { readonly archiveAt: string; readonly keyName: string };
  /** A person's first save of a prepared backup file from the Dashboard: its size only, never its
   * name. */
  readonly "backup.downloaded": { readonly bytes: number };
  readonly "upgrade.allow_requested": { readonly version: string };
  readonly "upgrade.withdrawn": { readonly version: string };
  /** Who turned this box from practice into the live restaurant, written in live's own log. */
  readonly "venue.live_started": Record<string, never>;
  readonly "credentials.saved": { readonly keyVersion: number };
  readonly "credentials.removed": { readonly keyVersion: number };
  /** The taxpayer-name exception in slice 2 registry rule 1. */
  readonly "taxpayer.legal_name_changed": { readonly from: string; readonly to: string };
  readonly "taxpayer.domicile_changed": Record<string, never>;
  readonly "taxpayer.tax_id_changed": Record<string, never>;
  readonly "person.email_changed": Record<string, never>;
  /** Never record a guest's label or allergens. */
  readonly "party.allergy_answered": {
    readonly customer?: true;
    readonly answer: "none" | "allergies";
    readonly guestCount: number;
  };
  readonly "access_role.member_added": {
    readonly roleId: string;
    readonly builtInKey: string | null;
    readonly name: string | null;
  };
  readonly "access_role.member_removed": {
    readonly roleId: string;
    readonly builtInKey: string | null;
    readonly name: string | null;
  };
  readonly "access_role.created": {
    readonly name: string;
    readonly permissions: readonly string[];
    readonly copiedFromRoleId: string | null;
  };
  readonly "access_role.renamed": { readonly from: string; readonly to: string };
  readonly "access_role.deleted": {
    readonly name: string;
    readonly permissions: readonly string[];
  };
  readonly "access_role.permission_added": { readonly permission: string };
  readonly "access_role.permission_removed": { readonly permission: string };
  readonly "job_role.created": { readonly name: string };
  readonly "job_role.renamed": { readonly from: string; readonly to: string };
  readonly "job_role.deleted": { readonly name: string };
  readonly "job_role.hidden": { readonly name: string };
  readonly "job_role.member_added": { readonly staffRoleId: string; readonly name: string };
  readonly "job_role.member_removed": { readonly staffRoleId: string; readonly name: string };

  readonly "zone.closed_action_confirmed": { readonly closesAt: string };
  readonly "station.closed_for_day": {
    readonly businessDay: string;
    readonly sendsTo: string | null;
    readonly authorizedBy: string;
  };
  readonly "station.reopened": {
    readonly businessDay: string;
    readonly sendsTo: string | null;
    readonly authorizedBy: string;
  };
  /** The subject is the former main box; ids only. */
  readonly "handover.return_abandoned": {
    readonly operationId: string;
    readonly sourceNodeId: string;
  };
  /** The subject is the former main box ordered to reset; ids only. */
  readonly "handover.reset_ordered": {
    readonly orderId: string;
    readonly operationId: string;
    readonly acceptLoss: boolean;
  };
  /** The subject is the former main box that acknowledged its order; `lacking` names, per module,
   * the other boxes' chains it set aside. */
  readonly "handover.reset_acknowledged": {
    readonly orderId: string;
    readonly setAside: boolean;
    readonly lacking: Readonly<Record<string, readonly unknown[]>>;
  };
  /** The subject is the replaced old main box whose data workbook was downloaded through this box;
   * the workbook's row counts per tab, never a row. */
  readonly "handover.old_box_data_downloaded": {
    readonly invoiceRows: number;
    readonly orderRows?: number;
    readonly paymentRows?: number;
    readonly hoursRows?: number;
    readonly activityRows?: number;
  };

  /** Who saved which document and its new revision; never a document value. */
  readonly "settings.saved": { readonly revision: number };
  /** Never the account number: the change is told to administrators by email instead. */
  readonly "venue.bank_account_changed": Record<string, never>;
  /** Who removed a never-joined standby from the membership chart, at which term. */
  readonly "membership.node_removed": { readonly contactUrl: string; readonly term: number };
  /** Who cleared a removed machine from the chart, freeing its place, at which term. */
  readonly "membership.node_cleared": { readonly term: number };
  /** Calendar dates and invoice counts only; never a customer or supplier named in the file. */
  readonly "accountant_export.downloaded": {
    readonly from: string;
    readonly to: string;
    readonly invoices: number;
    readonly purchases: number;
  };
  /** Who asked for a month of invoices for the tax office, which month (`YYYY-MM`) and how many
   * invoices it held when they asked; never a customer named in it. */
  readonly "tax_office.month_requested": { readonly month: string; readonly invoices: number };
  /** Who downloaded the file of deferred payments, for which business days, and its row
   * count; never a customer named in the file. */
  readonly "deferred_payment_export.downloaded": {
    readonly from: string;
    readonly to: string;
    readonly rows: number;
  };
  /** A discount given on an open bill and held on it until its invoice: what it was given on, its
   * value as given, what it took off then, its reason and people, by id, and the held discount
   * it replaced, if any. */
  readonly "discount.given": {
    readonly discountId: string;
    readonly on: {
      readonly kind: "dish" | "extra" | "set_menu" | "bill";
      readonly targetName: string | null;
    };
    readonly action: "comp" | "discount_percent" | "discount_amount";
    readonly percentBp: number | null;
    readonly amount: string | null;
    readonly takes: string;
    readonly reasonId: string;
    readonly reasonName: string;
    readonly requestedBy: string;
    readonly approvedBy: string | null;
    readonly replaces: string | null;
  };
  /** A held discount taken off its bill before the invoice, by its Remove or by the answer to a
   * changed dish's question: the till row's first row's id, what it was given on, its value as
   * held, and `left`, the amount still held when it was only lowered (null when it went).
   * `approvedBy`, by id, is whoever's PIN let the removal take another held discount past its
   * limit; null when no PIN was asked for. */
  readonly "discount.removed": {
    readonly discountId: string;
    readonly on: {
      readonly kind: "dish" | "extra" | "set_menu" | "bill";
      readonly targetName: string | null;
    };
    readonly action: "comp" | "discount_percent" | "discount_amount";
    readonly percentBp: number | null;
    readonly amount: string | null;
    readonly left: string | null;
    readonly approvedBy: string | null;
  };
  /** A held discount an invoice wrote although it no longer held as given, and what it took:
   * what it was given on, its value as given, and its reason and people, by id. */
  readonly "discount.written_as_it_stood": {
    readonly discountId: string;
    readonly why: "set_menu_gone" | "cut_down";
    readonly takes: string;
    readonly on: {
      readonly kind: "dish" | "extra" | "set_menu" | "bill";
      readonly targetName: string | null;
    };
    readonly action: "comp" | "discount_percent" | "discount_amount";
    readonly percentBp: number | null;
    readonly amount: string | null;
    readonly reasonId: string;
    readonly reasonName: string;
    readonly requestedBy: string;
    readonly approvedBy: string | null;
  };
  /** A line for an item not on the menu, by its first portion's id, its VAT-inclusive unit price
   * and who approved it (null: the person adding it held the permission). Never its typed name,
   * which staff may write a guest's name into. */
  readonly "order.custom_item_added": {
    readonly lineId: string;
    readonly unitPriceGross: string;
    readonly authorizedBy: string | null;
  };
  /** Who kept as a tip what a bill was paid over its total: the whole amount, and
   * how much each bill payment moved from its applied money to its tip. */
  readonly "bill.overpaid_kept_as_tip": {
    readonly amount: string;
    readonly payments: readonly { readonly billPaymentId: string; readonly amount: string }[];
  };
  /** Who used `amount` of the tip to pay what the bill still owed, and which payments it came from. */
  readonly "bill.tip_used": {
    readonly amount: string;
    readonly payments: readonly { readonly billPaymentId: string; readonly amount: string }[];
  };
  /** Keep the difference on a booking's payment: the bill payment that took off what the meal
   * still owed, what of the payment stays on its own invoice, and who approved it (the person
   * asking, when they held the permission). */
  readonly "bill.booking_payment_difference_kept": {
    readonly billPaymentId: string;
    readonly kept: string;
    readonly authorizedBy: string;
  };
}
export type ActivityKind = keyof ActivityKindData;
export interface ActivityKindRule {
  readonly subject: string;
}
export const ACTIVITY_KINDS = {
  "dashboard.signed_in": { subject: "person" },
  "dashboard.signed_out": { subject: "person" },
  "photo.deleted": { subject: "media_image" },
  "menu_edition.rescheduled": { subject: "menu_version" },
  "menu.deleted": { subject: "menu" },
  "product.deleted": { subject: "product" },
  "product.takeaway_vat_corrected": { subject: "product" },
  "backup.master_key_checked": { subject: "node" },
  "upgrade.allow_requested": { subject: "node" },
  "upgrade.withdrawn": { subject: "node" },
  "backup.downloaded": { subject: "node" },
  "venue.live_started": { subject: "node" },
  "credentials.saved": { subject: "credential" },
  "credentials.removed": { subject: "credential" },
  "taxpayer.legal_name_changed": { subject: "taxpayer" },
  "taxpayer.domicile_changed": { subject: "taxpayer" },
  "taxpayer.tax_id_changed": { subject: "taxpayer" },
  "person.email_changed": { subject: "person" },
  "party.allergy_answered": { subject: "party" },
  "access_role.member_added": { subject: "person" },
  "access_role.member_removed": { subject: "person" },
  "access_role.created": { subject: "access_role" },
  "access_role.renamed": { subject: "access_role" },
  "access_role.deleted": { subject: "access_role" },
  "access_role.permission_added": { subject: "access_role" },
  "access_role.permission_removed": { subject: "access_role" },
  "job_role.created": { subject: "job_role" },
  "job_role.renamed": { subject: "job_role" },
  "job_role.deleted": { subject: "job_role" },
  "job_role.hidden": { subject: "job_role" },
  "job_role.member_added": { subject: "person" },
  "job_role.member_removed": { subject: "person" },
  "zone.closed_action_confirmed": { subject: "zone" },
  "station.closed_for_day": { subject: "station" },
  "station.reopened": { subject: "station" },
  "handover.return_abandoned": { subject: "node" },
  "handover.reset_ordered": { subject: "node" },
  "handover.reset_acknowledged": { subject: "node" },
  "handover.old_box_data_downloaded": { subject: "node" },
  "settings.saved": { subject: "settings" },
  "venue.bank_account_changed": { subject: "settings" },
  "membership.node_removed": { subject: "node" },
  "membership.node_cleared": { subject: "node" },
  "deferred_payment_export.downloaded": { subject: "report" },
  "accountant_export.downloaded": { subject: "report" },
  "tax_office.month_requested": { subject: "report" },
  "bill.overpaid_kept_as_tip": { subject: "working_order" },
  "bill.tip_used": { subject: "working_order" },
  "bill.booking_payment_difference_kept": { subject: "working_order" },
  "order.custom_item_added": { subject: "working_order" },
  "discount.given": { subject: "working_order" },
  "discount.removed": { subject: "working_order" },
  "discount.written_as_it_stood": { subject: "working_order" },
} as const satisfies Record<ActivityKind, ActivityKindRule>;
export type ActivitySubjectKind = (typeof ACTIVITY_KINDS)[ActivityKind]["subject"];
