import type { DashboardContribution } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import { boxTimeWord } from "@waitron/ui/src/i18n/box-time.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { TABLE_LABEL } from "../i18n/strings/go-live.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { boxStatusAddress } from "../navigation.js";
import { LEAST_TO_FREE } from "../least-to-free.js";

export const DETAILS = "/venue-settings/view/business";
/** Each action's words, and its own page where it has one. */
const ACTIONS = {
  connect: ["go_live.connect", boxStatusAddress()],
  try_again: ["cloud.try_again"],
  start_again: ["cloud.restart"],
  check_card_payments: ["nav.check_card_payments", "/check-card-payments"],
  free_space: ["go_live.free_space", boxStatusAddress("disk")],
  see_space: ["go_live.see_space", boxStatusAddress("disk")],
  open_venue_settings: ["go_live.open_venue_settings", "/venue-settings"],
  change_details: ["go_live.change", DETAILS],
  card_readers: ["nav.payments", "/payments"],
  servers: ["nav.servers", "/servers"],
  users: ["nav.staff", "/staff"],
  open_box_status: ["disk_stop.open_box_status", "/box-status"],
  cloud_services: ["nav.cloud", "/cloud"],
  open_cloud: ["suggestions.open_cloud"],
  sign_in_administrator: ["go_live.sign_in_administrator"],
} as const satisfies Record<string, readonly [StringKey, string?]>;

export type GoLiveAction = keyof typeof ACTIONS | "check_time";

export function goLiveAction(action: GoLiveAction): { label: string; page?: string } {
  if (action === "check_time") return { label: boxTimeWord(currentLocale(), "box_time.title") };
  const [words, page]: readonly [StringKey, string?] = ACTIONS[action];
  return { label: t(words), page };
}

export interface GoLiveError {
  code: string;
  params: object;
}

export const asRefusal = (error: unknown): GoLiveError => ({
  code: codeOf(error),
  params: paramsOf(error) ?? {},
});

/** The box fills in `freeable` only after it has said that the run failed. */
export const failureKey = (error?: object) =>
  JSON.stringify(error, (key, value: unknown) => (key === "freeable" ? undefined : value));

type Details = { legalName?: string; taxId?: string };
export const sameDetails = (page: object | undefined, pressed: Details = {}) =>
  !!page &&
  "legalName" in page &&
  page.legalName === pressed.legalName &&
  "taxId" in page &&
  page.taxId === pressed.taxId;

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
  /** The Cloud account's address, for `open_cloud`. */
  account?: string;
}

interface Params {
  reason?: string;
  field?: string | null;
  kind?: "payment" | "refund";
  count?: number;
  amount?: string;
  place?: string | number | null;
  freeable?: number | null;
  accountUrl?: string;
}

interface Clause {
  clause: string;
  values?: Readonly<Record<string, string>>;
  action?: GoLiveAction;
}

/** One action before the start, another after a failure. */
type ByWhen = Record<GoLiveContext["when"], GoLiveAction | undefined>;
const AGAIN: ByWhen = { before: "try_again", failed: "start_again" };
const SERVICES_OR_AGAIN: ByWhen = { before: "cloud_services", failed: "start_again" };
const ACCOUNT: ByWhen = { before: "cloud_services", failed: "open_cloud" };
const ADMIN: ByWhen = { before: "sign_in_administrator", failed: undefined };

/** Codes whose reason, where there is one, names the cause. */
const REASONED = ["go_live.refused", "cloud.binding_conflict"];

/** By code, or by the reason of one of `REASONED`. */
const CAUSES = new Map<string, [StringKey, (GoLiveAction | ByWhen)?]>([
  ["business_day_waiting", ["go_live.business_day_waiting", "open_venue_settings"]],
  ["reader_test", ["go_live.reader_test", "card_readers"]],
  ["no_internet", ["go_live.no_internet", "connect"]],
  ["time_not_synchronised", ["go_live.clock_unchecked", "check_time"]],
  ["another_box", ["go_live.another_box", "servers"]],
  ["change_unfinished", ["go_live.change_unfinished", AGAIN]],
  ["box_host.busy", ["go_live.change_unfinished", AGAIN]],
  ["box.shutdown_in_progress", ["go_live.change_unfinished", AGAIN]],
  ["person_not_allowed", ["go_live.admin_only", ADMIN]],
  ["authorization.not_permitted", ["go_live.admin_only", ADMIN]],
  ["person.suspended", ["go_live.admin_only", ADMIN]],
  ["person_no_email", ["go_live.no_email", "users"]],
  ["server.unreleased_build", ["go_live.test_version", "open_box_status"]],
  ["cloud.unavailable", ["go_live.cloud_unreached", AGAIN]],
  ["safe_mode", ["go_live.safe_mode"]],
  ["live_on_another_box", ["go_live.live_elsewhere"]],
  ["cloud_unfinished", ["go_live.cloud_unfinished", "cloud_services"]],
  ["permission_denied", ["go_live.cloud_no_owner", ACCOUNT]],
  ["transfer_pending", ["go_live.cloud_transfer_pending", ACCOUNT]],
  ["billing_business_change", ["go_live.cloud_other_plan", ACCOUNT]],
  ["backup_settings_missing", ["go_live.cloud_no_backups", AGAIN]],
  ["cloud.binding_conflict", ["go_live.cloud_refused", SERVICES_OR_AGAIN]],
  ["cloud.registration_conflict", ["go_live.cloud_refused", SERVICES_OR_AGAIN]],
  ["cloud.state_invalid", ["go_live.cloud_unreadable", "cloud_services"]],
]);

/** Whether a refusal with this code is about who asked. */
export const lacksTheRight = (code: string) => CAUSES.get(code)?.[1] === ADMIN;

const CLOCK_REASONS = ["second_clock_missing", "clock_disagreement", "clock_unconfirmed"];

const CHANGED = new Map<string | null | undefined, StringKey>([
  ["address", "go_live.changed_address"],
  ["legal_name", "go_live.changed_legal_name"],
  ["tax_id", "go_live.changed_tax_id"],
]);

/** A table stands in the sentence; any other label, or the order's number, in brackets. */
function placeWords(place: string | number): string {
  if (typeof place === "number")
    return `(${fill("payments.stuck.order", { number: String(place) })})`;
  return TABLE_LABEL.test(place) ? fill("go_live.at_table", { place }) : `(${place})`;
}

function moneyOpen({ kind, count = 1, amount = "0", place }: Params): Clause {
  const action = "check_card_payments";
  const refund = kind === "refund";
  if (count > 1) {
    const clause = t(refund ? "go_live.refunds_open" : "go_live.payments_open");
    return { clause, values: { count: String(count) }, action };
  }
  const clause = t(refund ? "go_live.refund_open" : "go_live.payment_open");
  const values = { amount: formatMoney(amount, currentLocale()) };
  // Money of no order has no place.
  if (place == null) return { clause: clause.replace("{place} ", ""), values, action };
  return { clause, values: { ...values, place: placeWords(place) }, action };
}

/** The product's own causes, by `key`: the code, or its reason. */
function ownCause(key: string, params: Params, when: "before" | "failed"): Clause | undefined {
  if (key === "money_open") return moneyOpen(params);
  if (key === "space_low") {
    const free = (params.freeable ?? 0) >= LEAST_TO_FREE;
    return { clause: t("go_live.space_low"), action: free ? "free_space" : "see_space" };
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
  const next = typeof action === "object" ? action[when] : action;
  const unknown = next === "open_cloud" && !params.accountUrl;
  return { clause: t(words), action: unknown ? "cloud_services" : next };
}

/** What stops Go live, and the action that helps, if one does. */
export function goLiveCause(error: GoLiveError, context: GoLiveContext): GoLiveCause {
  const { when, legalName, taxId, contributed } = context;
  const params: Params = error.params;
  const { code } = error;
  if (when === "before" && code === "go_live.refused" && params.reason === "details_changed")
    return { text: t("go_live.details_changed") };
  const frame = (cause: string) =>
    fill(when === "before" ? "go_live.cannot_start" : "go_live.failed", { cause });
  if (code === "setup.clock_step_unsaved")
    return { text: t("box_status.clock.admin.set.refused.pending_step"), action: AGAIN[when] };
  const clock = code === "sif.allocation_invalid" && CLOCK_REASONS.includes(params.reason ?? "");
  const key = (REASONED.includes(code) && params.reason) || code;
  const found =
    contributed?.(error, when) ?? ownCause(clock ? "time_not_synchronised" : key, params, when);
  if (found === undefined) return { text: codeMessage("server.internal"), action: AGAIN[when] };
  const cause = pickWords(found.clause, when, { legalName, taxId, ...found.values });
  const { action } = found;
  const account = action === "open_cloud" ? params.accountUrl : undefined;
  return { text: frame(cause), action, account };
}

/** For somebody who lost the right during a run, which may go on without them. */
export const lostTheRight = (): GoLiveCause => ({
  text: pickWords(t("go_live.admin_only"), "before", {}),
  action: "sign_in_administrator",
});

/** Fills a clause. Before the start it is a sentence of its own. A name can end in a full stop. */
function pickWords(
  clause: string,
  when: "before" | "failed",
  values: Readonly<Record<string, string>>,
): string {
  const filled = clause.replace(
    /\[([^|\]]*)\|([^\]]*)\]|\{(\w+)\}/g,
    (whole, before: string, failed: string, name: string | undefined) =>
      name === undefined ? (when === "before" ? before : failed) : (values[name] ?? whole),
  );
  const text = filled.replace(/\.\.$/, ".");
  if (when === "failed") return text;
  return text.charAt(0).toLocaleUpperCase(currentLocale()) + text.slice(1);
}
