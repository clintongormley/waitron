export function shiftFor<T extends { startsAt: string; endsAt: string }>(
  shifts: readonly T[],
  now: number,
  eligibleNext?: (shift: T) => boolean,
): T | undefined {
  return (
    shifts.find((shift) => Date.parse(shift.startsAt) <= now && now < Date.parse(shift.endsAt)) ??
    shifts.find(
      (shift) => now < Date.parse(shift.startsAt) && (!eligibleNext || eligibleNext(shift)),
    )
  );
}
