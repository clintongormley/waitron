/** The floor plan editor's address; its Back goes to `back`. */
export function layoutPath(setId: string, zoneId: string, back: string): string {
  return `/floor-plan/set/${encodeURIComponent(setId)}/zone/${encodeURIComponent(zoneId)}?back=${encodeURIComponent(back)}`;
}
