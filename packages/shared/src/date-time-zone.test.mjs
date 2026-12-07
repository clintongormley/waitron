import { execFileSync } from "node:child_process";
import process from "node:process";
import { URL } from "node:url";
import { expect, it } from "vitest";

it("follows a change to the local zone while preserving date-only values", () => {
  // Node only applies changes to TZ in the main thread.
  // The formatter is a standalone module, so the child can load it directly with Node.
  const moduleUrl = new URL("./date-time.ts", import.meta.url).href;
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
        import { formatRecentMinute, formatBusinessDate, formatDayAndMonth, formatAbsoluteDate }
          from ${JSON.stringify(moduleUrl)};
        const at = "2026-11-06T00:09:00Z";
        const options = { now: new Date("2026-11-06T06:00:00Z") };
        console.log(formatRecentMinute(at, "en-GB", options));
        process.env.TZ = "America/New_York";
        console.log(formatRecentMinute(at, "en-GB", options));
        for (const zone of ["America/New_York", "Europe/Madrid"]) {
          process.env.TZ = zone;
          console.log(formatBusinessDate("2027-01-01", "en-GB"));
          console.log(formatDayAndMonth("2027-01-01", "en-GB"));
          console.log(formatAbsoluteDate("2027-01-01", "en-GB"));
        }
      `,
    ],
    { env: { ...process.env, TZ: "UTC" }, encoding: "utf8", timeout: 4_000 },
  );
  expect(output.trim().split("\n")).toEqual([
    "Today 00:09",
    "Yesterday 19:09",
    "Fri 1 Jan",
    "1 Jan",
    "1 Jan 2027",
    "Fri 1 Jan",
    "1 Jan",
    "1 Jan 2027",
  ]);
});
