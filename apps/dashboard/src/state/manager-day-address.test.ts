import { expect, it } from "vitest";
import { hoursText } from "@waitron/dashboard-modules/hours-ui";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { attendanceItem } from "../../test/attendance-fixtures.js";
import {
  dayAddressRefusal,
  dayAddressRequest,
  dayEditRefusal,
  dayReadRefusal,
} from "./manager-day-address.js";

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

it("selects a saved request by ID and checks edit eligibility when needed", () => {
  const request = attendanceItem({ id: "request", status: "waiting-manager" });
  const closed = attendanceItem({ id: "closed", status: "approved" });
  const items = [closed, request];
  expect(dayAddressRequest(items, "request", "manager")).toEqual({ item: request });
  expect(dayAddressRequest(items, "closed")).toEqual({ item: closed });
  expect(dayAddressRequest(items, "closed", "manager")).toEqual({
    refusal: "correction.not_pending",
  });
  expect(dayAddressRequest(items, "missing")).toEqual({ refusal: "correction.not_pending" });
});

it("refuses a saved edit for the viewer's own day", () => {
  expect(dayEditRefusal("worker", "worker")).toBe(
    hoursText(currentLocale(), "hours.cannot_approve_own"),
  );
  expect(dayEditRefusal("worker", "manager")).toBeUndefined();
});
