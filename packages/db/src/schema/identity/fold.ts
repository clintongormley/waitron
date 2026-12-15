import { foldForUniqueness } from "@waitron/shared";

export { foldForUniqueness };

type PersonInsertish = {
  displayName: string;
  displayNameFolded?: string;
  email?: string | null;
  emailFolded?: string | null;
  pendingEmail?: string | null;
  pendingEmailFolded?: string | null;
};

// SQLite's lower() leaves accented capitals unchanged. Store the folded keys so ordinary indexes
// can enforce uniqueness on every connection.
export function withFoldedPersonChanges<const T extends object>(changes: T): T {
  const row = { ...changes } as Record<string, unknown>;
  for (const [raw, folded] of [
    ["displayName", "displayNameFolded"],
    ["email", "emailFolded"],
    ["pendingEmail", "pendingEmailFolded"],
  ] as const) {
    if (row[folded] !== undefined) continue;
    const value = row[raw];
    if (typeof value === "string") row[folded] = foldForUniqueness(value);
    else if (value === null) row[folded] = null;
  }
  return row as T;
}

export function withFoldedPersonKeys<const T extends PersonInsertish>(
  values: T,
): T & { displayNameFolded: string };
export function withFoldedPersonKeys<const T extends PersonInsertish>(
  values: readonly T[],
): (T & { displayNameFolded: string })[];
export function withFoldedPersonKeys(values: PersonInsertish | readonly PersonInsertish[]): object {
  return Array.isArray(values)
    ? values.map((row) => withFoldedPersonChanges(row))
    : withFoldedPersonChanges(values);
}
