/** Whether an end set for the arrival `from` still holds when the booking arrives at `time`. The same
 * arrival always keeps it. Another keeps it only when it comes before the end on the evening that
 * starts at `dayStart`. */
export function keepsSetEnd(
  { from, until }: { from: string; until: string },
  time: string,
  dayStart: string,
): boolean {
  const clock = (at: string) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3, 5));
  const minute = (at: string) => (clock(at) - clock(dayStart) + 1440) % 1440;
  return clock(time) === clock(from) || minute(time) < (minute(until) || 1440);
}
