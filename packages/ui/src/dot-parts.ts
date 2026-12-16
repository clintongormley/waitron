import { css, html, type TemplateResult } from "lit";

/** `parts`, words or words with an icon, joined by " · ", each an inline block ending in its own
 * dot, so no line starts with a dot unless a part's last word and its dot together are wider than
 * the column. */
export function dotParts(parts: readonly (TemplateResult | string)[]): TemplateResult[] {
  return parts.map((part, index) =>
    index === parts.length - 1
      ? html`<span class="dot-part">${part}</span>`
      : html`<span class="dot-part">${part}<span class="dot"> ·</span></span> `,
  );
}

/** A part as wide as its column at most, so a word longer than the column breaks inside it. */
export const dotPartStyles = css`
  .dot-part {
    display: inline-block;
    max-inline-size: 100%;
    overflow-wrap: break-word;
  }
  .dot-part .dot {
    white-space: nowrap;
  }
`;
