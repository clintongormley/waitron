import { cdp } from "vitest/browser";
/** Taps the top window's viewport point under `point`, which is in this test frame's coordinates. */
export async function tap(
  session: ReturnType<typeof cdp>,
  point: { x: number; y: number },
): Promise<void> {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  const touch = { x: frame.left + point.x * scale, y: frame.top + point.y * scale };
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

export function centre(rect: DOMRect): { x: number; y: number } {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}
