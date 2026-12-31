import type { JoinPlace } from "@waitron/shared";

export function beside(table: JoinPlace, places: ReadonlyMap<string, JoinPlace>) {
  const across: string[] = [];
  const down: string[] = [];
  const turn = (table.rotation * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const epsilon = 1e-9;
  for (const [id, other] of places) {
    if (other.rotation !== table.rotation || other === table) continue;
    const dx = other.x - table.x + (other.width - table.width) / 2;
    const dy = other.y - table.y + (other.height - table.height) / 2;
    const x = Math.abs(dx * cos + dy * sin);
    const y = Math.abs(dy * cos - dx * sin);
    // Half the shorter side overlaps when the centres differ by at most half the longer side.
    if (
      Math.abs(x - (table.width + other.width) / 2) <= 1 + epsilon &&
      y <= Math.max(table.height, other.height) / 2 + epsilon
    )
      across.push(id);
    if (
      Math.abs(y - (table.height + other.height) / 2) <= 1 + epsilon &&
      x <= Math.max(table.width, other.width) / 2 + epsilon
    )
      down.push(id);
  }
  return { across, down };
}
