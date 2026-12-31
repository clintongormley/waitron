import { createProfile, deleteProfile, saveSeasonPaint } from "@waitron/bookings";
import { seasons, type Transaction } from "@waitron/db";

/** Approved pictures 03 to 05. Monday, Sunday evening and the Bar period stay unpainted. */
export async function seedBookingHours(
  tx: Transaction,
  departmentId: string,
  zones: ReadonlyMap<string, string>,
  names: { quiet: string; busy: string },
): Promise<void> {
  const [dining, terrace] = [zones.get("dining")!, zones.get("terrace")!];
  const free = (sizes: number) => Array<null>(sizes).fill(null);
  const quiet = await createProfile(tx, departmentId, {
    name: names.quiet,
    colour: "teal",
    arrivals: { kind: "any", everyMinutes: 15, keptMinutes: 120, guestsPerTime: 12 },
    largestParty: 8,
    zones: [
      { zoneId: dining, sizes: free(8), walkInTables: 0 },
      { zoneId: terrace, sizes: [...free(6), 0, 0], walkInTables: 0 },
    ],
    accept: { kind: "sometimes", partiesOver: 6, lessThanHours: null },
  });
  const busy = await createProfile(tx, departmentId, {
    name: names.busy,
    colour: "orange",
    arrivals: { kind: "sittings", times: ["13:30", "15:30", "20:30", "22:30"] },
    largestParty: 8,
    zones: [
      { zoneId: dining, sizes: [2, 5, ...free(6)], walkInTables: 2 },
      { zoneId: terrace, sizes: [0, 3, ...free(6)], walkInTables: 0 },
    ],
    accept: { kind: "sometimes", partiesOver: 6, lessThanHours: 3 },
  });
  // The standard profile, stored by the first save, has the department's id.
  await deleteProfile(tx, departmentId, departmentId, new Date());

  const quietDay = [
    { profileId: quiet.id, startsAt: "13:00", endsAt: "15:00" },
    { profileId: quiet.id, startsAt: "20:00", endsAt: "22:30" },
  ];
  const busyLunch = { profileId: busy.id, startsAt: "13:00", endsAt: "16:00" };
  const busyDinner = { profileId: busy.id, startsAt: "20:00", endsAt: "23:00" };
  const days = [
    [busyLunch],
    [],
    quietDay,
    quietDay,
    quietDay,
    [quietDay[0], busyDinner],
    [busyLunch, busyDinner],
  ].map((blocks, weekday) => ({ weekday, blocks }));
  for (const { id } of await tx.select({ id: seasons.id }).from(seasons))
    await saveSeasonPaint(tx, departmentId, id, days, new Date());
}
