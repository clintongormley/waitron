export interface Dated {
  id: string | null;
  startsOn: string;
}

// Terms and profile versions are kept in ascending order, one entry per start day.
export function inForce<T extends Dated>(rows: readonly T[], day: string): T | undefined {
  let current: T | undefined;
  for (const row of rows) {
    if (row.startsOn > day) break;
    current = row;
  }
  return current;
}

export function nextAfter<T extends Dated>(rows: readonly T[], day: string): T | undefined {
  return rows.find((row) => row.startsOn > day);
}

export function applyFrom<T extends Dated>(
  rows: readonly T[],
  day: string,
  values: Omit<T, keyof Dated>,
): T[] {
  const existing = rows.find((row) => row.startsOn === day);
  const change = { ...values, id: existing?.id ?? null, startsOn: day } as T;
  return [
    ...rows.filter((row) => row.startsOn < day),
    change,
    ...rows.filter((row) => row.startsOn > day),
  ];
}
