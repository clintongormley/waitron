import { starterName } from "@waitron/country-packs";
import { readTaxpayer, readVenue, type Transaction } from "@waitron/db";
import { STARTER_COURSE_NAMES } from "@waitron/venue-service";
import type { DemoCourseKey } from "@waitron/country";
import { createCourse, listCourses } from "../../src/kitchen.js";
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
  let language: "en" | "es" = "en";
  let displayOrder = (courses.at(-1)?.displayOrder ?? -1) + 1;
  for (const course of dataSet.courses) {
    if ("starter" in course) {
      const translated = starterName(STARTER_COURSE_NAMES, course.starter, "es");
      const [match, duplicate] = courses.filter(
        ({ name }) => name === course.starter || name === translated,
      );
      if (match === undefined || duplicate !== undefined)
        throw new Error(`seedCourses: expected one starter course "${course.starter}"`);
      if (match.name !== course.starter) language = "es";
      ids.set(course.key, match.id);
    } else {
      const { id } = await createCourse(tx, {
        name: course.name[language],
        displayOrder,
        heldUntilFired: !course.fireNow,
      });
      ids.set(course.key, id);
      displayOrder += 1;
    }
  }
  return ids;
}
