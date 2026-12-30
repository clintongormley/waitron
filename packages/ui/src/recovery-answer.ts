/** The JSON the page of a box whose start failed answers (`recovery-surface.ts`). */
export function isRecoveryAnswer(answer: unknown): boolean {
  if (typeof answer !== "object" || answer === null) return false;
  const { failures, level } = answer as { failures?: unknown; level?: unknown };
  return typeof failures === "number" && typeof level === "string";
}
