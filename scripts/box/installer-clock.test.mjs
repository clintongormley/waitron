import { expect, it } from "vitest";
import { clockFloorMs, setClock } from "./installer-clock.mjs";

it("requires the build timestamp", () => {
  expect(clockFloorMs(() => ({ mtimeMs: 123.9 }))).toBe(123);
  expect(() =>
    clockFloorMs(() => {
      throw new Error("missing");
    }),
  ).toThrow("missing");
});
it.each([true, false])(
  "requires this boot's marker and a synchronised clock, marker %s",
  async (marker) => {
    let elapsed = 0;
    const calls = [];
    const event = await setClock(9, {
      now: () => elapsed,
      utc: () => 123456,
      sleep: async (ms) => {
        elapsed += ms;
      },
      exists: () => marker,
      run: async (cmd, args) => {
        calls.push([cmd, ...args]);
        return elapsed >= 2000 ? "yes\n" : "no\n";
      },
    });
    expect(calls[0]).toEqual(["systemctl", "start", "systemd-timesyncd"]);
    expect(event).toEqual({
      kind: "clock-set",
      requestId: 9,
      atMs: marker ? 2000 : 60000,
      ok: marker,
      utcMs: marker ? 123456 : null,
    });
  },
);
