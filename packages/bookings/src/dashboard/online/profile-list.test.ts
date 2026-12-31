import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { bookingProfilePath } from "./booking-profile-path.js";
import { profileList } from "./profile-list.js";

const host = document.createElement("div");
afterEach(() => {
  render(null, host);
  host.remove();
});

function show() {
  setLocale("en");
  document.body.append(host);
  render(
    profileList(
      [
        {
          id: "busy",
          name: "Busy",
          colour: "orange",
          arrivals: { kind: "sittings", times: ["12:00"] },
        },
        {
          id: "quiet",
          name: "Quiet",
          colour: "teal",
          arrivals: { kind: "any", everyMinutes: 15, keptMinutes: 90, guestsPerTime: null },
        },
      ],
      false,
    ),
    host,
  );
}

const tab = "/venue-operations/department/d1/view/online-booking";

it("keeps new and existing profile addresses under the department", () => {
  expect(bookingProfilePath("d1")).toBe(tab + "/new");
  expect(bookingProfilePath("d1", "busy")).toBe(tab + "/profile/busy");
});

it("shows arrival summaries without links to unavailable editors", () => {
  show();
  const rows = host.querySelectorAll("li");
  expect(rows[0]?.textContent).toContain("Sittings");
  expect(rows[1]?.textContent).toContain("Every 15 min");
  expect(host.querySelector("a, wt-row-actions, wt-button")).toBeNull();
  expect(host.textContent).toContain("No booking hours are painted yet.");
});
