import { outward, rotatedRect, type PlanPlacement, type PlanRect } from "../floor-plan-geometry.js";

// A join's bounding box can have empty space at its upper right.
export function pencilPosition(members: readonly { placement: PlanPlacement }[], box: PlanRect) {
  const first = members[0]!.placement;
  if (members.length === 1 && (first.shape === "round" || first.rotation % 90 === 0)) return {};
  let right = -Infinity;
  for (const { placement: p } of members) {
    const rect = rotatedRect(p);
    if (rect.y > box.y + 1e-9) continue;
    const across = outward("right", p.rotation);
    const down = outward("bottom", p.rotation);
    const dx = (axis: typeof across, size: number) =>
      ((Math.abs(axis.y) < 1e-9 ? Math.abs(axis.x) : -Math.sign(axis.y) * axis.x) * size) / 2;
    const x = p.x + p.width / 2 + dx(across, p.width) + dx(down, p.height);
    right = Math.max(right, x);
  }
  return { right: ((box.x + box.width - right) / box.width) * 100 + "%" };
}
