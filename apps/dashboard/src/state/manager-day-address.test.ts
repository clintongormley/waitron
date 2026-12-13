import { expect, it } from "vitest";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { dayAddressRefusal, dayReadRefusal } from "./manager-day-address.js";

it("distinguishes an impossible day from a worker missing from the list", () => {
  const people = [{ personId: "worker" }];
  expect(dayAddressRefusal("worker", "2026-02-29", people)).toBe(
    t("attendance.day_address_invalid"),
  );
  expect(dayAddressRefusal("gone", "2026-02-28", people)).toBe(codeMessage("person.not_found"));
  expect(dayAddressRefusal("worker", "2026-02-28", people)).toBeUndefined();
});

it.each(["attendance.invalid", "authorization.not_permitted"])(
  "ends a saved day read refused with %s",
  (code) => {
    expect(dayReadRefusal(code, { keepForRetry: true })).toBe(codeMessage(code));
    expect(dayReadRefusal("connection.failed", { keepForRetry: true })).toBeUndefined();
  },
);
