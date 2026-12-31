import { html } from "lit";
export function guestTiles(selected: number | undefined, count: (n: number) => void, last = 10) {
  return Array.from(
    { length: last },
    (_, i) =>
      html`<wt-choice-tile
        centered
        check-position="hidden"
        variant="pill"
        .label=${i + 1 === last ? last + "+" : String(i + 1)}
        .selected=${Math.min(selected ?? 0, last) === i + 1}
        @click=${() => count(i + 1)}
      ></wt-choice-tile>`,
  );
}
