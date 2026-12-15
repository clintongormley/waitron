/** Keep name comparisons independent of machine locale and preserve accents. */
export function foldForUniqueness(value: string): string {
  return value.trim().normalize("NFC").toLowerCase().normalize("NFC");
}
