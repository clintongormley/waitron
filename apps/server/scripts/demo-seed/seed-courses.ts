import { starterName } from "@waitron/country-packs";
import { readTaxpayer, readVenue, type Transaction } from "@waitron/db";
import { STARTER_COURSE_NAMES } from "@waitron/venue-service";
import type { DemoCourseKey } from "@waitron/country";
import { listCourses } from "../../src/kitchen.js";
import { ownsDemoDataSet, type DemoDataSet } from "./data-set.js";

export async function seedCourses(
  tx: Transaction,
  dataSet: DemoDataSet,
): Promise<ReadonlyMap<DemoCourseKey, string> | undefined> {
  const venue = await readVenue(tx);
  const taxpayer = await readTaxpayer(tx);
  if (!ownsDemoDataSet(dataSet, { country: taxpayer?.country, area: venue.province ?? undefined }))
    return undefined;

  const courses = await listCourses(tx);
  const ids = new Map<DemoCourseKey, string>();
  for (const { key, starter } of dataSet.courses) {
    const translated = starterName(STARTER_COURSE_NAMES, starter, "es");
    const [match, duplicate] = courses.filter(
      ({ name }) => name === starter || name === translated,
    );
    if (match === undefined || duplicate !== undefined)
      throw new Error(`seedCourses: expected one starter course "${starter}"`);
    ids.set(key, match.id);
  }
  return ids;
}
