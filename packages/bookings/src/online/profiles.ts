import { and, eq } from "drizzle-orm";
import { starterName } from "@waitron/country-packs";
import { floorZones, isUniqueViolation, menuPeriods, type Transaction } from "@waitron/db";
import { AppError, compareNamedLabels, firstUnusedCalendarColour } from "@waitron/shared";
import { assertDepartment, readStarterStaffLanguage } from "@waitron/venue-service";
import { bookingProfiles } from "../schema/booking-profiles.js";
import { STARTER_BOOKING_PROFILE_NAMES } from "../starter-content.js";
import { STANDARD_PROFILE, type BookingProfile, type BookingProfileInput } from "./profile.js";
import "../errors.js";

async function storedProfiles(tx: Transaction, departmentId: string) {
  await assertDepartment(tx, departmentId);
  return tx.select().from(bookingProfiles).where(eq(bookingProfiles.departmentId, departmentId));
}

async function unusedColour(tx: Transaction, departmentId: string) {
  const profiles = await storedProfiles(tx, departmentId);
  const periods = await tx
    .select({ colour: menuPeriods.colour })
    .from(menuPeriods)
    .where(eq(menuPeriods.departmentId, departmentId));
  return firstUnusedCalendarColour([...profiles, ...periods]);
}

/** Its id is the department's, so it is the same before and after it is stored. */
async function standardProfile(tx: Transaction, departmentId: string) {
  return {
    ...STANDARD_PROFILE,
    id: departmentId,
    departmentId,
    name: starterName(
      STARTER_BOOKING_PROFILE_NAMES,
      STANDARD_PROFILE.name,
      await readStarterStaffLanguage(tx),
    ),
    colour: await unusedColour(tx, departmentId),
  };
}

/** Call before writing anything that needs the department to have a stored profile. */
export async function storeStandardProfile(tx: Transaction, departmentId: string): Promise<void> {
  if ((await storedProfiles(tx, departmentId)).length > 0) return;
  await tx.insert(bookingProfiles).values(await standardProfile(tx, departmentId));
}

async function activeZoneIds(tx: Transaction, departmentId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ id: floorZones.id })
    .from(floorZones)
    .where(and(eq(floorZones.departmentId, departmentId), eq(floorZones.active, true)));
  return new Set(rows.map(({ id }) => id));
}

export async function listProfiles(
  tx: Transaction,
  departmentId: string,
): Promise<BookingProfile[]> {
  const rows = await storedProfiles(tx, departmentId);
  if (rows.length === 0) return [await standardProfile(tx, departmentId)];
  const active = await activeZoneIds(tx, departmentId);
  // A profile whose zones are all gone keeps an empty list: null would open every zone.
  return rows
    .map((row) => ({
      ...row,
      zones: row.zones?.filter(({ zoneId }) => active.has(zoneId)) ?? null,
    }))
    .sort(compareNamedLabels);
}

export async function readProfile(
  tx: Transaction,
  departmentId: string,
  profileId: string,
): Promise<BookingProfile> {
  const profile = (await listProfiles(tx, departmentId)).find(({ id }) => id === profileId);
  if (profile === undefined) throw new AppError("booking_profile.not_found", { profileId });
  return profile;
}

/** Stores the standard profile and checks the zones before `write`, then names a taken name. */
async function writeProfile(
  tx: Transaction,
  departmentId: string,
  { name, zones }: BookingProfileInput,
  write: () => Promise<BookingProfile[]>,
  mayHaveNoZones = false,
): Promise<BookingProfile> {
  await storeStandardProfile(tx, departmentId);
  if (zones !== null) {
    const active = await activeZoneIds(tx, departmentId);
    if (zones.length === 0 ? !mayHaveNoZones : zones.some(({ zoneId }) => !active.has(zoneId)))
      throw new AppError("booking_profile.invalid", { field: "zones" });
  }
  try {
    return (await write())[0]!;
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("booking_profile.name_taken", { name });
    throw error;
  }
}

export const createProfile = (tx: Transaction, departmentId: string, input: BookingProfileInput) =>
  writeProfile(tx, departmentId, input, async () => {
    const colour = input.colour ?? (await unusedColour(tx, departmentId));
    return tx
      .insert(bookingProfiles)
      .values({ ...input, departmentId, colour })
      .returning();
  });

export async function saveProfile(
  tx: Transaction,
  departmentId: string,
  profileId: string,
  input: BookingProfileInput,
): Promise<BookingProfile> {
  const { zones } = await readProfile(tx, departmentId, profileId);
  const write = async () =>
    tx.update(bookingProfiles).set(input).where(eq(bookingProfiles.id, profileId)).returning();
  return writeProfile(tx, departmentId, input, write, zones?.length === 0);
}

/** Deleting the last one brings the standard profile back. */
export async function deleteProfile(
  tx: Transaction,
  departmentId: string,
  profileId: string,
): Promise<void> {
  await readProfile(tx, departmentId, profileId);
  await tx.delete(bookingProfiles).where(eq(bookingProfiles.id, profileId));
}
