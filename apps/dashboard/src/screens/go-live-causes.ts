import type { DashboardContribution } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import { boxTimeWord } from "@waitron/ui/src/i18n/box-time.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LEAST_TO_FREE } from "../least-to-free.js";

const ACTION_LABELS = {
  try_again: "cloud.try_again",
  start_again: "cloud.restart",
  check_card_payments: "nav.check_card_payments",
  free_space: "go_live.free_space",
  see_space: "go_live.see_space",
  open_venue_settings: "go_live.open_venue_settings",
  change_details: "go_live.change_details",
  card_readers: "nav.payments",
  servers: "nav.servers",
  users: "nav.staff",
  open_box_status: "disk_stop.open_box_status",
  cloud_services: "nav.cloud",
  sign_in_administrator: "go_live.sign_in_administrator",
} as const satisfies Record<string, StringKey>;

export type GoLiveAction = keyof typeof ACTION_LABELS | "check_time";

export function goLiveActionLabel(action: GoLiveAction): string {
  return action === "check_time"
    ? boxTimeWord(currentLocale(), "box_time.title")
    : t(ACTION_LABELS[action]);
}

export interface GoLiveError {
  code: string;
  params: object;
}

export interface GoLiveContext {
  /** `failed` once the run has begun its work; `before` when nothing has changed. */
  when: "before" | "failed";
  legalName: string;
  taxId: string;
  contributed: DashboardContribution["goLiveCause"];
}

export interface GoLiveCause {
  text: string;
  action?: GoLiveAction;
}

interface Params {
  reason?: string;
  field?: string | null;
  kind?: "payment" | "refund";
  count?: number;
  amount?: string;
  place?: string | number | null;
  person?: string | null;
  freeable?: number | null;
}

interface Clause {
  clause: string;
  values?: Readonly<Record<string, string>>;
  action?: GoLiveAction;
}

const AGAIN = { before: "try_again", failed: "start_again" } as const;

/** By code, or by the reason of a `go_live.refused`. */
const CAUSES = new Map<string, [StringKey, GoLiveAction | typeof AGAIN]>([
  ["business_day_waiting", ["go_live.business_day_waiting", "open_venue_settings"]],
  ["reader_test", ["go_live.reader_test", "card_readers"]],
  ["time_not_synchronised", ["go_live.clock_unchecked", "check_time"]],
  ["another_box", ["go_live.another_box", "servers"]],
  ["change_unfinished", ["go_live.change_unfinished", AGAIN]],
  ["box_host.busy", ["go_live.change_unfinished", AGAIN]],
  ["box.shutdown_in_progress", ["go_live.change_unfinished", AGAIN]],
  ["person_no_email", ["go_live.no_email", "users"]],
  ["server.unreleased_build", ["go_live.test_version", "open_box_status"]],
  ["cloud.unavailable", ["go_live.cloud_unreached", AGAIN]],
  ["cloud.binding_conflict", ["go_live.cloud_refused", "cloud_services"]],
  ["cloud.registration_conflict", ["go_live.cloud_refused", "cloud_services"]],
]);

const CLOCK_REASONS = ["second_clock_missing", "clock_disagreement", "clock_unconfirmed"];
const NOT_ADMIN = ["person_not_allowed", "authorization.not_permitted", "person.suspended"];

const CHANGED = new Map<string | null | undefined, StringKey>([
  ["address", "go_live.changed_address"],
  ["legal_name", "go_live.changed_legal_name"],
  ["tax_id", "go_live.changed_tax_id"],
]);

const CLOUD_REASONS = new Map<string | undefined, [StringKey, GoLiveAction | typeof AGAIN]>([
  ["billing_business_change", ["cloud.billing_business_change", "cloud_services"]],
  ["permission_denied", ["cloud.permission_denied", "cloud_services"]],
  ["backup_settings_missing", ["cloud.backup_settings_missing", AGAIN]],
]);

function moneyOpen({ kind, count = 1, amount = "0", place }: Params): Clause {
  const action = "check_card_payments";
  const refund = kind === "refund";
  if (count > 1) {
    const clause = t(refund ? "go_live.refunds_open" : "go_live.payments_open");
    return { clause, values: { count: String(count) }, action };
  }
  const clause = t(refund ? "go_live.refund_open" : "go_live.payment_open");
  const values = { amount: formatMoney(amount, currentLocale()) };
  // An order at no table has its number for a place, and money of no order has none.
  if (place == null) return { clause: clause.replace("{place} ", ""), values, action };
  const at =
    typeof place === "number"
      ? fill("go_live.at_order", { place: fill("orders.order_number", { number: String(place) }) })
      : fill("go_live.at_table", { place });
  return { clause, values: { ...values, place: at }, action };
}

/** The product's own causes, by `key`: the code, or the reason of a `go_live.refused`. */
function ownCause(key: string, params: Params, when: "before" | "failed"): Clause | undefined {
  if (key === "money_open") return moneyOpen(params);
  if (key === "space_low") {
    const free = (params.freeable ?? 0) >= LEAST_TO_FREE;
    return { clause: t("go_live.space_low"), action: free ? "free_space" : "see_space" };
  }
  if (NOT_ADMIN.includes(key)) {
    if (when === "before")
      return { clause: t("go_live.admin_only"), action: "sign_in_administrator" };
    const { person } = params;
    return person
      ? { clause: t("go_live.person_not_admin"), values: { person } }
      : { clause: t("go_live.not_admin") };
  }
  if (when === "failed" && key === "cancelled")
    return { clause: t("go_live.cancelled"), action: "start_again" };
  if (when === "failed" && key === "details_changed") {
    const clause = t(CHANGED.get(params.field) ?? "go_live.changed_details");
    return { clause, action: "start_again" };
  }
  const known = CAUSES.get(key);
  if (known === undefined) return undefined;
  const [words, action] = known;
  return { clause: t(words), action: typeof action === "string" ? action : action[when] };
}

/** What stops Go live, and the action that helps, if one does. */
export function goLiveCause(error: GoLiveError, context: GoLiveContext): GoLiveCause {
  const { when, legalName, taxId, contributed } = context;
  const params: Params = error.params;
  const { code } = error;
  if (code === "go_live.refused" && when === "before") {
    if (params.reason === "cancelled") return { text: t("go_live.was_cancelled") };
    if (params.reason === "details_changed") return { text: t("go_live.details_changed") };
  }
  const frame = (cause: string) =>
    fill(when === "before" ? "go_live.cannot_start" : "go_live.failed", { cause });
  const why = code === "cloud.binding_conflict" ? CLOUD_REASONS.get(params.reason) : undefined;
  if (why !== undefined) {
    const [words, action] = why;
    return {
      text:
        when === "before"
          ? frame(t(words))
          : `${frame(pickWords(t("go_live.cloud_refused"), when, {}))} ${t(words)}`,
      action: typeof action === "string" ? action : action[when],
    };
  }
  const clock = code === "sif.allocation_invalid" && CLOCK_REASONS.includes(params.reason ?? "");
  const key = code === "go_live.refused" ? (params.reason ?? "") : code;
  const found =
    contributed?.(error, when) ?? ownCause(clock ? "time_not_synchronised" : key, params, when);
  if (found === undefined)
    return {
      text: codeMessage("server.internal"),
      ...(when === "failed" && { action: "start_again" }),
    };
  const cause = pickWords(found.clause, when, { legalName, taxId, ...found.values });
  return { text: frame(cause), action: found.action };
}

/** Fills a clause. Before the start it is a sentence of its own. */
function pickWords(
  clause: string,
  when: "before" | "failed",
  values: Readonly<Record<string, string>>,
): string {
  const text = clause.replace(
    /\[([^|\]]*)\|([^\]]*)\]|\{(\w+)\}/g,
    (whole, before: string, failed: string, name: string | undefined) =>
      name === undefined ? (when === "before" ? before : failed) : (values[name] ?? whole),
  );
  if (when === "failed") return text;
  return text.charAt(0).toLocaleUpperCase(currentLocale()) + text.slice(1);
}
