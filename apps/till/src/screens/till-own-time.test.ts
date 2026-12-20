import { LitElement, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { attendanceInbox, attendancePrompt } from "../../test/attendance-fixtures.js";
import { clockState, deferred } from "../../test/clock-app.js";
import { hoursView } from "../../test/hours-fixtures.js";
import type { TillApi } from "../api/client.js";
import type { PersonHours } from "../api/client.js";
import type { Drill } from "../state/till-app-types.js";
import { TillOwnTime } from "./till-own-time.js";
import type { TillHoursScreen } from "./till-hours-screen.js";

class OwnTimeHost extends LitElement {}
customElements.define("own-time-test-host", OwnTimeHost);

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

it("Try again with no Hours read started waits for its first Hours read and asks for the questions again", async () => {
  const hours = deferred<PersonHours>();
  const api = {
    getClockState: vi.fn().mockResolvedValue(clockState("working", "in")),
    getAttendanceInbox: vi.fn().mockResolvedValue({
      ...attendanceInbox([attendancePrompt({ personId: "p1" })]),
      personId: "p1",
    }),
    getHours: vi.fn().mockReturnValue(hours.promise),
    listMyShifts: vi.fn().mockResolvedValue([]),
  } as unknown as TillApi;
  const host = document.body.appendChild(new OwnTimeHost());
  hosts.push(host);
  const shown: { drill?: Drill } = {};
  const time = new TillOwnTime(host, {
    api: () => api,
    operatorSession: () => 0,
    signIn: () => 0,
    operatorPersonId: () => "p1",
    operatorName: () => "Ana",
    live: () => undefined,
    drill: () => shown.drill,
    hoursAllowed: () => true,
    router: () => undefined,
    staff: () => [],
    clockPage: () => false,
    setClockPage: () => undefined,
    setAttendancePage: () => undefined,
    logout: async () => undefined,
    openHours: () => undefined,
    popDrill: () => undefined,
    closeDrill: () => undefined,
    requestLeave: (proceed) => void proceed(),
    loadFloorAfterClockPrompt: () => undefined,
  });
  time.startAttendance("p1", 0, 0);
  time.startClocking("p1", 0, 0, false);
  await vi.waitFor(() => expect(time.checkTimesCount).toBe(1));
  expect(api.getAttendanceInbox).toHaveBeenCalledOnce();
  shown.drill = { kind: "hours" };
  const place = host.appendChild(document.createElement("div"));
  render(time.renderHours("Back"), place);
  const screen = place.querySelector<TillHoursScreen>("till-hours-screen")!;
  let settled = false;
  const retried = screen.retryRead!().then(() => (settled = true));
  await vi.waitFor(() => expect(api.getHours).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(settled, "settled before the Hours read answered").toBe(false);
  hours.resolve(hoursView({ personId: "p1" }));
  await retried;
  expect(api.getAttendanceInbox).toHaveBeenCalledTimes(2);
});
