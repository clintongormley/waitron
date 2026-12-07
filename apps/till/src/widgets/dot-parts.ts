import { css, html, type TemplateResult } from "lit";

/** `parts` joined by " · ", each wrapping as one unit, so a line breaks only after a dot unless a
 * part's last word and its dot are wider than the column. The dot sits inside the part before it:
 * a line may break on either side of an inline block, whatever text is beside it. */
export function dotParts(parts: readonly string[]): TemplateResult[] {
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
