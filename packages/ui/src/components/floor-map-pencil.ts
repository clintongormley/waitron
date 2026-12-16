import { outward, rotatedRect, type PlanPlacement, type PlanRect } from "../floor-plan-geometry.js";

// The most north-easterly corner maximises x - y. A tie puts the pencil at the top.
function corner(p: PlanPlacement) {
  let x = p.x + p.width / 2;
  let y = p.y + p.height / 2;
  if (p.shape === "round")
    return { x: x + (p.width * Math.SQRT1_2) / 2, y: y - (p.height * Math.SQRT1_2) / 2 };
  for (const side of ["right", "bottom"] as const) {
    const axis = outward(side, p.rotation);
    const score = axis.x - axis.y;
    const sign = Math.abs(score) < 1e-9 ? -Math.sign(axis.y) : Math.sign(score);
    const distance = (sign * (side === "right" ? p.width : p.height)) / 2;
    x += axis.x * distance;
    y += axis.y * distance;
  }
  return { x, y };
}

export function pencilPosition(
  members: readonly { placement: PlanPlacement }[],
  box: PlanRect,
  scale: number,
) {
  const first = members[0]!.placement;
  if (members.length === 1 && (first.shape === "round" || first.rotation % 90 === 0)) return {};
  const points = members
    .filter(({ placement }) => rotatedRect(placement).y <= box.y + 1e-9)
    .map(({ placement }) => corner(placement));
  const point = points.reduce((a, b) => (a.x > b.x ? a : b));
  const top = (point.y - box.y) * scale;
  const right = (box.x + box.width - point.x) * scale;
  if (Math.abs(top) < 1e-9 && Math.abs(right) < 1e-9) return {};
  return {
    top: top + "px",
    right:
      (box.height * scale) / 2 - top < 19
        ? `min(${right}px, 50% - var(--pencil-size))`
        : right + "px",
  };
}
