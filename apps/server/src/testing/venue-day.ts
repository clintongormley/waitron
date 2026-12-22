const realDate = Date;
let resume: (() => void) | undefined;

// A test that restores real timers after setSystemTime can also restore the machine date.
if (typeof vi !== "undefined") beforeEach(() => resume?.());

// Booking dates and payment lookups read Date directly. Keep them on the till's day
// with time still running. The standalone time-zone process supplies its own clock.
export function startVenueDay() {
  if (typeof vi === "undefined" || Date !== realDate || vi.getMockedSystemTime()) return;
  const start = Date.parse("2026-12-22T12:00:00Z") - performance.now();
  class VenueDate extends realDate {
    constructor(...args: unknown[]) {
      super(...((args.length ? args : [VenueDate.now()]) as [number]));
    }

    static override now() {
      return Math.floor(start + performance.now());
    }
  }
  resume = () => {
    if (Date === realDate && !vi.getMockedSystemTime()) vi.stubGlobal("Date", VenueDate);
  };
  resume();
}
