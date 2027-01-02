// Side-effect import: registers the `station.*`/`course.*` codes this file throws (errors.ts).
import "./errors.js";
import { count, eq, sql } from "drizzle-orm";
import {
  AppError,
  DEFAULT_READY_WARNING_AFTER_MINUTES,
  DEFAULT_STATION_THRESHOLDS,
  FALLBACK_LOCALE,
  compareStationNames,
} from "@waitron/shared";
import {
  checkFailed,
  isUniqueViolation,
  kitchenCourses,
  floorZones,
  products,
  kitchenStations,
  nextStationColour,
  newId,
} from "@waitron/db";
import type { BumpMode, ChangesAfterSending, StationColour, TicketGrouping } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import {
  assertProductWritable,
  mergeOptionalTranslations,
  productWithId,
  prepareNameReview,
  readContentLanguages,
  type ProductScope,
} from "@waitron/menu";
import { assertStationDestination } from "@waitron/venue-service";
export { COURSE_REFERENCES, coursesInUse } from "./course-delete.js";
import { VENUE_SERVICE } from "./modules.js";
import { checkedStationPrinterIds, replaceStationPrinters } from "./station-printers.js";
import { assertStationTiming } from "./kitchen-timing.js";
import type { StationTimingPatch } from "./kitchen-timing.js";

// Nothing here authorizes. The write verbs are called only from the kitchen routes, gated by
// `venue.configure` (`withVenueAuth` in management-request-fields.ts) and, where a station's printers are
// sent, `hardware.manage` too (`authorizeStationPrinters`), and from the product editor's save,
// gated by `MENU_WRITE_PERMISSION` (menu-api.ts). The reads have other callers, not all
// gated.

export interface Station {
  id: string;
  name: string;
  /** The venue's single fallback station, enforced by the partial unique `kitchen_stations_default_key`.
   *  Written only by {@link setDefaultStation} / {@link createStation}, never a plain update. */
  isDefault: boolean;
  active: boolean;
  showsRestOfOrder: boolean;
  printMovedSlips: boolean;
  colour: StationColour;
  ticketGrouping: TicketGrouping;
  printHeldWork: boolean;
  bumpMode: BumpMode;
  changesAfterSending: ChangesAfterSending;
  waitsForPass: boolean;
  warmAfterMinutes: number;
  overdueAfterMinutes: number;
  forgottenAfterMinutes: number;
  readyWarningAfterMinutes: number;
  whenClosedSendsTo: string | null;
}

/**
 * Assert `stationId` names a LIVE station of this venue — present and `active`; otherwise
 * `station.not_found`. The foreign keys to a station enforce existence only, so this read is what
 * rejects a retired station.
 */
export async function requireLiveStation(tx: Transaction, stationId: string): Promise<void> {
  const { rows } = await tx.execute<{ active: boolean | null }>(
    sql`select (select ${kitchenStations.active} from ${kitchenStations}
      where ${kitchenStations.id} = ${stationId}) as active`,
  );
  if (!rows[0]!.active) {
    throw new AppError("station.not_found", { stationId });
  }
}

/**
 * Clear the venue's current default station. A new default is always clear-then-set, because
 * `kitchen_stations_default_key` allows only one default.
 */
async function clearDefault(tx: Transaction): Promise<void> {
  await tx
    .update(kitchenStations)
    .set({ isDefault: false })
    .where(eq(kitchenStations.isDefault, true));
}

type StationFields = {
  name?: string;
  showsRestOfOrder?: boolean;
  printMovedSlips?: boolean;
  colour?: StationColour;
  ticketGrouping?: TicketGrouping;
  printHeldWork?: boolean;
  bumpMode?: BumpMode;
  changesAfterSending?: ChangesAfterSending;
  waitsForPass?: boolean;
  printerIds?: readonly string[];
  whenClosedSendsTo?: string | null;
};

export async function createStation(
  tx: Transaction,
  input: StationFields & { name: string; isDefault?: boolean; thresholds?: StationTimingPatch },
): Promise<{ id: string }> {
  const thresholds = input.thresholds ?? {};
  assertStationTiming(thresholds, DEFAULT_STATION_THRESHOLDS, { name: input.name });
  const id = newId();
  if (input.whenClosedSendsTo != null)
    await assertStationDestination(tx, id, input.whenClosedSendsTo);
  const printerIds = await checkedStationPrinterIds(tx, input.printerIds ?? []);
  if (input.isDefault) {
    await clearDefault(tx);
  }
  try {
    await tx.insert(kitchenStations).values({
      id,
      printerIds,
      name: input.name,
      isDefault: input.isDefault ?? false,
      printMovedSlips: input.printMovedSlips ?? true,
      showsRestOfOrder: input.showsRestOfOrder,
      ticketGrouping: input.ticketGrouping,
      printHeldWork: input.printHeldWork,
      bumpMode: input.bumpMode,
      changesAfterSending: input.changesAfterSending,
      whenClosedSendsToStationId: input.whenClosedSendsTo,
      waitsForPass: input.waitsForPass ?? false,
      colour: input.colour === undefined ? await nextStationColour(tx) : input.colour,
      warmAfterMinutes: thresholds.warmAfterMinutes ?? DEFAULT_STATION_THRESHOLDS.warmAfterMinutes,
      overdueAfterMinutes:
        thresholds.overdueAfterMinutes ?? DEFAULT_STATION_THRESHOLDS.overdueAfterMinutes,
      forgottenAfterMinutes:
        thresholds.forgottenAfterMinutes ?? DEFAULT_STATION_THRESHOLDS.forgottenAfterMinutes,
      readyWarningAfterMinutes:
        thresholds.readyWarningAfterMinutes ?? DEFAULT_READY_WARNING_AFTER_MINUTES,
    });
    return { id };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("station.name_taken", { name: input.name });
    }
    throw error;
  }
}

export async function listStations(tx: Transaction): Promise<Station[]> {
  const stations = await tx
    .select({
      id: kitchenStations.id,
      name: kitchenStations.name,
      isDefault: kitchenStations.isDefault,
      active: kitchenStations.active,
      showsRestOfOrder: kitchenStations.showsRestOfOrder,
      printMovedSlips: kitchenStations.printMovedSlips,
      colour: kitchenStations.colour,
      ticketGrouping: kitchenStations.ticketGrouping,
      printHeldWork: kitchenStations.printHeldWork,
      bumpMode: kitchenStations.bumpMode,
      changesAfterSending: kitchenStations.changesAfterSending,
      waitsForPass: kitchenStations.waitsForPass,
      warmAfterMinutes: kitchenStations.warmAfterMinutes,
      overdueAfterMinutes: kitchenStations.overdueAfterMinutes,
      forgottenAfterMinutes: kitchenStations.forgottenAfterMinutes,
      readyWarningAfterMinutes: kitchenStations.readyWarningAfterMinutes,
      whenClosedSendsTo: kitchenStations.whenClosedSendsToStationId,
    })
    .from(kitchenStations)
    .where(eq(kitchenStations.active, true))
    .orderBy(kitchenStations.name, kitchenStations.id);
  return stations
    .map((station) => ({ ...station, printMovedSlips: station.printMovedSlips ?? true }))
    .sort((a, b) => compareStationNames(a.name, b.name) || a.id.localeCompare(b.id));
}

/** The active stations, each with how it stands today. */
export async function listStationsToday(tx: Transaction) {
  const listed = await listStations(tx);
  const states = await VENUE_SERVICE.stationStates(tx, new Date());
  return listed.map((station) => {
    const state = states.get(station.id);
    return {
      ...station,
      open: state?.open ?? false,
      sendsTo: state?.sendsTo ?? null,
      why: state?.why ?? "switched_off",
    };
  });
}

export async function updateStation(
  tx: Transaction,
  id: string,
  patch: StationFields & StationTimingPatch,
): Promise<void> {
  if (Object.hasOwn(patch, "active"))
    throw new AppError("management.request_invalid", { field: "active" });
  await requireLiveStation(tx, id);
  const {
    warmAfterMinutes,
    overdueAfterMinutes,
    forgottenAfterMinutes,
    readyWarningAfterMinutes,
    printerIds,
    whenClosedSendsTo,
    ...set
  } = patch;
  if (whenClosedSendsTo != null) await assertStationDestination(tx, id, whenClosedSendsTo);
  const timingPatch: StationTimingPatch = {};
  if (warmAfterMinutes !== undefined) timingPatch.warmAfterMinutes = warmAfterMinutes;
  if (overdueAfterMinutes !== undefined) timingPatch.overdueAfterMinutes = overdueAfterMinutes;
  if (forgottenAfterMinutes !== undefined)
    timingPatch.forgottenAfterMinutes = forgottenAfterMinutes;
  if (readyWarningAfterMinutes !== undefined)
    timingPatch.readyWarningAfterMinutes = readyWarningAfterMinutes;
  const [station] = await tx
    .select({
      name: kitchenStations.name,
      warmAfterMinutes: kitchenStations.warmAfterMinutes,
      overdueAfterMinutes: kitchenStations.overdueAfterMinutes,
      forgottenAfterMinutes: kitchenStations.forgottenAfterMinutes,
    })
    .from(kitchenStations)
    .where(eq(kitchenStations.id, id));
  if (station === undefined) throw new AppError("station.not_found", { stationId: id });
  if (Object.keys(timingPatch).length > 0) {
    assertStationTiming(timingPatch, station, { id, name: station.name });
  }
  const changes = {
    ...set,
    ...timingPatch,
    ...(whenClosedSendsTo === undefined ? {} : { whenClosedSendsToStationId: whenClosedSendsTo }),
  };
  try {
    if (Object.keys(changes).length > 0) {
      await tx.update(kitchenStations).set(changes).where(eq(kitchenStations.id, id));
    }
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("station.name_taken", { name: patch.name! });
    }
    throw error;
  }
  if (printerIds !== undefined) await replaceStationPrinters(tx, id, printerIds);
}

export async function setDefaultStation(tx: Transaction, id: string): Promise<void> {
  await requireLiveStation(tx, id);
  await clearDefault(tx);
  await tx.update(kitchenStations).set({ isDefault: true }).where(eq(kitchenStations.id, id));
}

// ── Kitchen courses ──────────────────────────────────────────────────────────────────────────────
// Like the station verbs, minus the default.

export interface Course {
  id: string;
  name: string;
  customerNames: Record<string, string>;
  displayOrder: number;
  active: boolean;
  heldUntilFired: boolean;
  fireAnyTime: boolean;
  warnMinutes: number | null;
  productCount: number;
  fireNowZoneIds: string[];
}

/**
 * Assert `courseId` names a LIVE course of this venue — present and `active`; otherwise
 * `course.not_found`.
 */
export async function requireLiveCourse(tx: Transaction, courseId: string): Promise<void> {
  const { rows } = await tx.execute<{ active: boolean | null }>(
    sql`select (select ${kitchenCourses.active} from ${kitchenCourses}
      where ${kitchenCourses.id} = ${courseId}) as active`,
  );
  if (!rows[0]!.active) {
    throw new AppError("course.not_found", { courseId });
  }
}

/**
 * Assert `courseId` names a course of this venue, active or not; otherwise `course.not_found`.
 * A course deleted while it holds items must stay fireable: its held food already carries the
 * course, so releasing it needs the course to exist, not to be offered. A NEW routing target uses
 * {@link requireLiveCourse}.
 */
export async function requireCourse(tx: Transaction, courseId: string): Promise<void> {
  const { rows } = await tx.execute<{ active: boolean | null }>(
    sql`select (select ${kitchenCourses.active} from ${kitchenCourses}
      where ${kitchenCourses.id} = ${courseId}) as active`,
  );
  if (rows[0]!.active === null) {
    throw new AppError("course.not_found", { courseId });
  }
}

/** Create a kitchen course. A duplicate live name is `course.name_taken`. */
export async function createCourse(
  tx: Transaction,
  input: { name: string } & Partial<
    Pick<Course, "displayOrder" | "heldUntilFired" | "fireAnyTime" | "warnMinutes">
  >,
): Promise<{ id: string }> {
  try {
    const [row] = await tx
      .insert(kitchenCourses)
      .values({
        name: input.name,
        displayOrder: input.displayOrder ?? 0,
        heldUntilFired: input.heldUntilFired,
        fireAnyTime: input.fireAnyTime,
        warnMinutes: input.warnMinutes,
      })
      .returning({ id: kitchenCourses.id });
    return { id: row!.id };
  } catch (error) {
    if (checkFailed(error, "kitchen_courses_timing_ck"))
      throw new AppError("management.request_invalid", { field: "fireAnyTime" });
    if (isUniqueViolation(error)) {
      throw new AppError("course.name_taken", { name: input.name });
    }
    throw error;
  }
}

/** Active courses in firing order: lowest `display_order` first, then `name`. */
export async function listCourses(tx: Transaction): Promise<Course[]> {
  const defaults = await readCourseFireNowZones(tx);
  const productCounts = tx
    .select({ courseId: products.courseId, total: count().as("total") })
    .from(products)
    .where(eq(products.active, true))
    .groupBy(products.courseId)
    .as("course_product_counts");
  const rows = await tx
    .select({
      id: kitchenCourses.id,
      name: kitchenCourses.name,
      customerNames: kitchenCourses.customerNames,
      displayOrder: kitchenCourses.displayOrder,
      active: kitchenCourses.active,
      heldUntilFired: kitchenCourses.heldUntilFired,
      fireAnyTime: kitchenCourses.fireAnyTime,
      warnMinutes: kitchenCourses.warnMinutes,
      productCount: sql<number>`coalesce(${productCounts.total}, 0)`.mapWith(Number),
    })
    .from(kitchenCourses)
    .leftJoin(productCounts, eq(kitchenCourses.id, productCounts.courseId))
    .where(eq(kitchenCourses.active, true))
    .orderBy(kitchenCourses.displayOrder, kitchenCourses.name);
  return rows.map((row) => ({ ...row, fireNowZoneIds: defaults.get(row.id) ?? [] }));
}

/**
 * Move an active course to index `to` of {@link listCourses}' order (past the end means last), and
 * renumber every active course's `displayOrder` to its index. An absent, inactive or other venue's
 * id throws `course.not_found`.
 */
export async function moveCourse(tx: Transaction, id: string, to: number): Promise<Course[]> {
  const courses = await listCourses(tx);
  const from = courses.findIndex((course) => course.id === id);
  if (from === -1) {
    throw new AppError("course.not_found", { courseId: id });
  }
  const [moving] = courses.splice(from, 1);
  courses.splice(Math.min(to, courses.length), 0, moving!);
  for (const [index, course] of courses.entries()) {
    if (course.displayOrder !== index) {
      await tx
        .update(kitchenCourses)
        .set({ displayOrder: index })
        .where(eq(kitchenCourses.id, course.id));
      course.displayOrder = index;
    }
  }
  return courses;
}

/**
 * Edit a live course's names or firing order; a live name collision is `course.name_taken`.
 */
export async function updateCourse(
  tx: Transaction,
  id: string,
  patch: Partial<
    Pick<
      Course,
      "name" | "displayOrder" | "customerNames" | "heldUntilFired" | "fireAnyTime" | "warnMinutes"
    >
  > & { reviewedNames?: unknown },
  fallbackLanguage: string = FALLBACK_LOCALE,
): Promise<void> {
  if (Object.hasOwn(patch, "active")) {
    throw new AppError("management.request_invalid", { field: "active" });
  }
  await requireLiveCourse(tx, id);
  const { name, displayOrder, customerNames, heldUntilFired, fireAnyTime, warnMinutes } = patch;
  const set = { name, displayOrder, customerNames, heldUntilFired, fireAnyTime, warnMinutes };
  if (patch.reviewedNames !== undefined && customerNames === undefined)
    throw new AppError("content.translation_invalid", {});
  if (Object.values(set).every((value) => value === undefined)) return;
  let settle;
  if (customerNames !== undefined) {
    const [stored] = await tx
      .select({ customerNames: kitchenCourses.customerNames })
      .from(kitchenCourses)
      .where(eq(kitchenCourses.id, id));
    const languages = await readContentLanguages(tx, fallbackLanguage);
    set.customerNames =
      mergeOptionalTranslations(stored!.customerNames, customerNames, languages) ?? {};
    settle = await prepareNameReview(tx, patch.reviewedNames, languages, [
      { kind: "course", id, customerName: set.customerNames },
    ]);
  }

  let updated: { id: string }[];
  try {
    updated = await tx
      .update(kitchenCourses)
      .set(set)
      .where(eq(kitchenCourses.id, id))
      .returning({ id: kitchenCourses.id });
  } catch (error) {
    if (checkFailed(error, "kitchen_courses_timing_ck"))
      throw new AppError("management.request_invalid", { field: "fireAnyTime" });
    if (isUniqueViolation(error)) {
      // Only `name` participates in a unique an UPDATE can trip here, so it was necessarily supplied.
      throw new AppError("course.name_taken", { name: patch.name! });
    }
    throw error;
  }
  if (updated.length === 0) {
    throw new AppError("course.not_found", { courseId: id });
  }
  await settle?.();
}

export async function setProductCourse(
  tx: Transaction,
  productId: string,
  courseId: string | null,
  scope: ProductScope = "top-level",
): Promise<void> {
  await assertProductWritable(tx, productId);
  const [product] = await tx
    .select({ id: products.id })
    .from(products)
    .where(productWithId(productId, scope));
  if (product === undefined) throw new AppError("product.not_found", { productId });
  if (courseId !== null) {
    await requireLiveCourse(tx, courseId);
  }
  await tx.update(products).set({ courseId }).where(productWithId(productId, scope));
}

export function courseForTill(
  { fireAnyTime, ...course }: Pick<Course, "id" | "name" | "displayOrder" | "fireAnyTime">,
  fireNowZones: ReadonlyMap<string, string[]>,
) {
  return {
    ...course,
    ...(fireAnyTime ? { fireAnyTime: true as const } : {}),
    fireNowZoneIds: fireNowZones.get(course.id) ?? [],
  };
}

export async function readCourseFireNowZones(tx: Transaction): Promise<Map<string, string[]>> {
  const zones = await tx
    .select({ id: floorZones.id })
    .from(floorZones)
    .where(eq(floorZones.active, true))
    .orderBy(floorZones.id);
  const fireNow = await tx
    .select({ id: kitchenCourses.id })
    .from(kitchenCourses)
    .where(eq(kitchenCourses.heldUntilFired, false));
  const zoneIds = zones.map(({ id }) => id);
  return new Map(fireNow.map(({ id }) => [id, zoneIds]));
}
