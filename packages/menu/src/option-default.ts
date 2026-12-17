// Imports nothing, so browser code can import it by path and share it with the server.

export function effectiveDefaultLabelId(
  labels: readonly { id: string; available: boolean }[],
  named: string | null,
): string | null {
  return labels.some((label) => label.id === named && label.available) ? named : null;
}
