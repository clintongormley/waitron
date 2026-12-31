// The factory's limits are described in `@waitron/db/testing/schema-conformance.js`. The checks in
// `drizzle/0000_baseline.sql` are named, so `checksInDdl`'s blindness to an anonymous check reaches
// nothing here.
import { CORE_MIGRATIONS } from "@waitron/db";
import { describeSchemaConformance } from "@waitron/db/testing/schema-conformance.js";
import { BOOKINGS_MIGRATIONS } from "../migrations.js";
import * as advances from "./booking-advances.js";
import * as paint from "./booking-paint.js";
import * as profiles from "./booking-profiles.js";
import * as bookings from "./bookings.js";

describeSchemaConformance({
  subjectName: "bookings",

  // Core supplies the tables referenced by booking foreign keys.
  prerequisites: [CORE_MIGRATIONS],
  subject: BOOKINGS_MIGRATIONS,
  declarations: { ...bookings, ...advances, ...profiles, ...paint },
  // True: `bookings.status` carries the `enumText`/`enumCheck` pair, through `enumType`.
  declaresClosedVocabularies: true,
});
