import { stat } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { and, eq, inArray, ne, notExists, sql } from "drizzle-orm";
import { STAYING_PAYMENT_PROVIDER } from "@waitron/composition";
import { credentialProvisioned } from "@waitron/credentials";
import {
  billPayments,
  persons,
  readNodeMembership,
  readVenueClock,
  refunds,
  sales,
  tableExists,
  type Database,
  type Transaction,
  type VenueDatabase,
  workingOrders,
} from "@waitron/db";
import { readPersonAuthority } from "@waitron/identity";
import { enabledModules, isEnabled } from "@waitron/module";
import { readNodeModeRow } from "@waitron/node-db";
import { IN_PROGRESS_PAYMENT_STATES, payments, readPaymentsSettings } from "@waitron/payments";
import {
  buildConfigurationBundle,
  restrictedPermissions,
  probeEnvironmentMove,
  type SetAsideIo,
} from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import {
  AppError,
  BOX_FILE_VARIABLES,
  builtRelease,
  businessDayAt,
  centsToDecimal,
  isUnset,
  readVariable,
  splitBusinessDayChanges,
  type BuiltRelease,
} from "@waitron/shared";
import { VENUE_FILE, WAL_SUFFIX } from "@waitron/store";
import { joinedAnotherBox } from "./box-tls-install.js";
import { cloudDisconnected } from "./cloud-archive-target.js";
import type { CloudConnection } from "./cloud-client.js";
import type { ServerConfig } from "./config.js";
import { fileBytes, freeBytes, type Statfs } from "./free-bytes.js";
import type { LeftoverSurvey } from "./free-space-now.js";
import { refuseGoLive, type GoLiveRefused } from "./go-live-refused.js";
import { hasOnlyPrimary } from "./membership-fence.js";
import { readModuleConfig } from "./module-config.js";
import { ALL_MODULES } from "./modules.js";
import {
  changeUnfinished,
  notServingPrimary,
  pairedOrHandingOver,
  replacedOrHandedOver,
} from "./other-box-check.js";
import { readerCheckRunning } from "./payments-reader-check-routes.js";
import { readSplitOrderLabel } from "./receipt-order.js";
import { refuseUnreleasedBuild } from "./release-check.js";
import { checkVenueDetails, parseVenueDetails } from "./setup-provision-input.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";

export interface GoLiveRefusalDeps {
  practice: Pick<VenueDatabase, "venue" | "node">;
  practiceNodeId: string;
  config: Pick<ServerConfig, "stateDir" | "venueDir" | "devMode" | "onboardingIntent">;
  /** The host's own environment, without the box's files. */
  baseEnv: NodeJS.ProcessEnv;
  timeServiceSynchronised: () => Promise<boolean>;
  confirmedTime?: (() => number | undefined) | undefined;
  cloud: Pick<CloudConnection, "status">;
  /** The parts safe mode still holds off; undefined on a box that started without it. */
  paused?: ((tx: Transaction) => Promise<string[]>) | undefined;
  now: () => Date;
  leftovers: () => Promise<Pick<LeftoverSurvey, "bytes">>;
  /** Set only by a test. */
  release?: BuiltRelease;
  /** Set only by a test. */
  statfs?: Statfs;
  /** Set only by a test. */
  moveIo?: SetAsideIo;
}

/** The person making the live restaurant, refused unless an active administrator with an email. */
export async function personGoingLive(practice: Database, personId: string) {
  const [person] = await practice.select().from(persons).where(eq(persons.id, personId));
  // Making live needs the built-in Administrator role, not only the right.
  if (person?.status !== "active" || !(await readPersonAuthority(practice, personId)).admin)
    refuseGoLive({ reason: "person_not_allowed", person: person?.displayName ?? null });
  const { email } = person;
  if (email === null) refuseGoLive("person_no_email");
  return { ...person, email };
}

async function anotherBox(deps: GoLiveRefusalDeps): Promise<boolean> {
  const { practice, practiceNodeId: nodeId, config } = deps;
  const list = await readNodeMembership(practice.venue);
  if (
    (await replacedOrHandedOver(config.stateDir, nodeId)) ||
    (await notServingPrimary(practice.node, nodeId)) ||
    (await pairedOrHandingOver(practice.node, nodeId)) ||
    (list !== null && !hasOnlyPrimary(list, nodeId))
  )
    return true;
  // A spare that took over keeps this mark for good, so a stored list and role outrank it.
  const known = list !== null && (await readNodeModeRow(practice.node, nodeId)) !== null;
  return !known && (await joinedAnotherBox(config.stateDir));
}

type MoneyOpen = Omit<Extract<GoLiveRefused, { reason: "money_open" }>, "reason">;

/** The real money on its way in, or else out. No money stands behind a simulated card. */
export async function moneyOpen(db: Transaction): Promise<MoneyOpen | null> {
  const simulator = "simulator";
  const pendingBill = eq(billPayments.state, "pending");
  const { id, workingOrderId, applied, tip, held } = billPayments;
  // The payments module may never have been installed.
  const taken = await tableExists(db, "payments");
  const simulated = db
    .select({ one: sql`1` })
    .from(payments)
    .where(and(eq(payments.billPaymentId, id), eq(payments.provider, simulator)));
  const bills = await db
    .select({ id, workingOrderId, cents: sql<number>`${applied} + ${tip} + ${held}` })
    .from(billPayments)
    .where(taken ? and(pendingBill, notExists(simulated)) : pendingBill);
  const charging = and(
    inArray(payments.state, IN_PROGRESS_PAYMENT_STATES),
    ne(payments.provider, simulator),
  );
  const charges = taken ? await db.select().from(payments).where(charging) : [];
  // A payment and its bill are one.
  const paying = new Map(bills.map((bill) => [bill.id, bill]));
  for (const { id, billPaymentId, workingOrderId, amount: cents } of charges)
    paying.set(billPaymentId ?? id, { id, workingOrderId, cents });
  if (paying.size > 0) return openMoney(db, "payment", [...paying.values()]);
  const back = await db
    .select({
      workingOrderId: sql<string | null>`coalesce(${workingOrderId}, ${sales.workingOrderId})`,
      cents: sql<number>`${refunds.appliedAmount} + ${refunds.tipAmount}`,
    })
    .from(refunds)
    .leftJoin(billPayments, eq(id, refunds.billPaymentId))
    .leftJoin(sales, eq(sales.id, refunds.saleId))
    .where(and(eq(refunds.state, "pending"), sql`${refunds.provider} is not ${simulator}`));
  return back.length === 0 ? null : openMoney(db, "refund", back);
}

async function openMoney(
  db: Transaction,
  kind: MoneyOpen["kind"],
  open: readonly { workingOrderId: string | null; cents: number }[],
): Promise<MoneyOpen> {
  const count = open.length;
  if (count > 1) return { kind, count };
  const { workingOrderId: id, cents } = open[0]!;
  const amount = centsToDecimal(cents);
  if (id === null) return { kind, count, amount, place: null };
  const number = workingOrders.orderNumber;
  const [order] = await db.select({ number }).from(workingOrders).where(eq(workingOrders.id, id));
  const place = (await readSplitOrderLabel(db, id)) ?? order!.number;
  return { kind, count, amount, place };
}

type DetailsDeps = Pick<GoLiveRefusalDeps, "practice" | "practiceNodeId" | "now">;

async function refuseWaitingBusinessDay(tx: Transaction, now: Date): Promise<void> {
  const clock = await readVenueClock(tx);
  if (splitBusinessDayChanges(clock, businessDayAt(clock, now)).waiting.length > 0)
    refuseGoLive("business_day_waiting");
}

async function spaceLow({ config, statfs }: GoLiveRefusalDeps): Promise<boolean> {
  const file = join(config.venueDir, VENUE_FILE);
  const log = await fileBytes(file + WAL_SUFFIX);
  const free = await freeBytes(config.stateDir, statfs);
  return free !== null && free < START_FREE_SPACE_FLOOR + (await stat(file)).size + log;
}

export async function tooLittleSpace({ leftovers }: Pick<GoLiveRefusalDeps, "leftovers">) {
  const found = await leftovers().catch(() => null);
  return { reason: "space_low", freeable: found?.bytes ?? null } as const;
}

export function assertPreparation(config: GoLiveRefusalDeps["config"]): void {
  if (config.onboardingIntent !== "prepare" || config.devMode) refuseGoLive("not_preparation");
}

export async function beforeClockCheck(deps: GoLiveRefusalDeps, personId: string) {
  const { practice, config } = deps;
  assertPreparation(config);
  refuseUnreleasedBuild("production", deps.release ?? builtRelease());
  // One the host sets would win over live's own `trading.env`.
  if (BOX_FILE_VARIABLES["trading.env"].some((name) => !isUnset(readVariable(deps.baseEnv, name))))
    refuseGoLive("environment_fixed");
  const person = await personGoingLive(practice.venue, personId);
  if (await anotherBox(deps)) refuseGoLive("another_box");
  if (await changeUnfinished(config.stateDir)) refuseGoLive("change_unfinished");
  const { paused } = deps;
  // Safe mode can hold Cloud off, and without Cloud nothing says that live sells on another box.
  if (paused && (await practice.venue.withReadTransaction(paused)).length > 0)
    refuseGoLive("safe_mode");
  await practice.venue.withReadTransaction((tx) => refuseWaitingBusinessDay(tx, deps.now()));
  const open = await practice.venue.withReadTransaction(moneyOpen);
  if (open !== null) refuseGoLive({ reason: "money_open", ...open });
  if (readerCheckRunning(practice.venue)) refuseGoLive("reader_test");
  return person;
}

export async function assertMayOpen(
  deps: GoLiveRefusalDeps,
  personId: string,
  purpose?: "go-live",
  signal?: AbortSignal,
) {
  await beforeClockCheck(deps, personId);
  if (!(await deps.timeServiceSynchronised()) && deps.confirmedTime?.() === undefined)
    refuseGoLive("time_not_synchronised");
  const connection = await deps.cloud.status(purpose, signal);
  if (
    connection.installation?.state === "unavailable" ||
    connection.installation?.state === "pending"
  )
    throw new AppError("cloud.unavailable", {});
  if (connection.installation?.wentLive) refuseGoLive("live_on_another_box");
  if (connection.state === "awaiting_cloud" || connection.state === "awaiting_local")
    refuseGoLive("cloud_unfinished");
  const registration =
    connection.state === "complete" &&
    connection.environment === "test" &&
    connection.installation?.state === "active"
      ? connection.registration
      : undefined;
  if (connection.demo || (!registration && !cloudDisconnected(connection)))
    throw new AppError("cloud.registration_conflict", {});
  if (await spaceLow(deps)) refuseGoLive(await tooLittleSpace(deps));
  return registration;
}

/** Refuses what must not go live. Asked before the wait and again once practice has stopped. */
export async function assertMayGoLive(
  deps: GoLiveRefusalDeps,
  personId: string,
  signal?: AbortSignal,
) {
  const registration = await assertMayOpen(deps, personId, "go-live", signal);
  // The swap cannot move a file between two disks. This moves folders, so two at once can collide.
  await probeEnvironmentMove(deps.config, deps.moveIo).catch((error: unknown) => {
    if (codeOf(error) !== "setup.start_again_set_aside_unavailable") throw error;
    refuseGoLive("venue_folder");
  });
  return registration;
}

export type PracticeDetails = Awaited<ReturnType<typeof readDetails>>;

/** Only the module that files knows an invoice series' code without practice's own invoice name. */
const FILING_MODULES = ALL_MODULES.filter(({ fiscal }) => fiscal !== undefined);

/** Practice's own business details and the modules it has on. */
export async function readDetails({ practice, practiceNodeId: nodeId, now }: DetailsDeps) {
  const at = now();
  return practice.venue.withReadTransaction(async (tx) => {
    // The bundle answers this with a refusal that names a field.
    await refuseWaitingBusinessDay(tx, at);
    const { venue } = await buildConfigurationBundle(
      tx,
      { nodeId },
      FILING_MODULES,
      at,
      {},
      restrictedPermissions(FILING_MODULES),
    );
    const modules = enabledModules(ALL_MODULES, await readModuleConfig(tx));
    return { venue, modules: modules.map(({ name }) => name) };
  });
}

/** Refuses practice's own details where setup would refuse them for a live restaurant. */
export function checkedForLive({ venue: details }: PracticeDetails) {
  const venue = parseVenueDetails(details);
  return { venue, contribution: checkVenueDetails(venue, "live") };
}

/** Whether practice has a Stripe login, and card payments and Stripe are switched on. */
export async function stripeOn(db: Database): Promise<boolean> {
  const { providers } = (await readPaymentsSettings(db)).doc;
  const on = isEnabled(await readModuleConfig(db), "payments");
  if (!on || providers[STAYING_PAYMENT_PROVIDER] === false) return false;
  return credentialProvisioned(db, "payments.stripe");
}

type ChangedDetail = Extract<GoLiveRefused, { reason: "details_changed" }>["field"];
const DETAIL: Readonly<Record<string, ChangedDetail>> = {
  ...{ legalName: "legal_name", taxId: "tax_id", taxpayerDomicile: "address" },
  ...{ addressLine1: "address", addressLine2: "address", postalCode: "address" },
  ...{ city: "address", province: "address" },
};

/** Refuses details that are not `before`, naming the one that changed. */
export function refuseChanged(now: PracticeDetails, before: PracticeDetails): void {
  if (isDeepStrictEqual(now, before)) return;
  const [is, was] = [now, before].map(({ venue, modules }) => ({ ...venue, modules }));
  const keys = Object.keys({ ...was, ...is }) as (keyof typeof is)[];
  const changed = keys.filter((key) => !isDeepStrictEqual(is![key], was![key]));
  const [field = null, ...others] = new Set(changed.map((key) => DETAIL[key] ?? null));
  refuseGoLive({ reason: "details_changed", field: others.length > 0 ? null : field });
}

/** Refuses when practice's details are no longer those of the first look. */
export async function assertDetailsUnchanged(
  deps: GoLiveRefusalDeps,
  before: PracticeDetails,
): Promise<void> {
  refuseChanged(await readDetails(deps), before);
}
