export const USUAL_STAY_MINUTES = 120;

export function usualStay(instant: Date) {
  return {
    arrivesAt: instant.toISOString(),
    untilAt: new Date(instant.getTime() + USUAL_STAY_MINUTES * 60_000).toISOString(),
  };
}
