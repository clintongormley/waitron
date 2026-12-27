import { css, html, nothing, type TemplateResult } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";

export interface CodeSquare {
  /** What the code opens, shown in bold above it. */
  name: string;
  /** The code's name, read aloud. */
  label: string;
  /** The drawing from `qrSvg`: undefined while it is awaited, null when it could not be made. */
  code?: string | null | undefined;
  /** What the square holds while the code is awaited. */
  loading: unknown;
}

export const codeSquareStyles = css`
  .code-square {
    display: grid;
    justify-items: center;
    gap: var(--wt-space-3);
    text-align: center;
  }
  .code-square strong {
    font-size: var(--wt-font-size-lg);
    overflow-wrap: anywhere;
  }
  .code {
    display: grid;
    place-items: center;
    inline-size: min(100%, max(var(--wt-space-6) * 3, 100dvh - var(--wt-space-6) * 7));
    max-inline-size: calc(var(--wt-space-6) * 8.5);
    aspect-ratio: 1;
    border-radius: var(--wt-radius-md);
    overflow: hidden;
  }
  .code svg {
    inline-size: 100%;
  }
`;

/** A code to scan, under the name of what it opens. */
export function codeSquare({ name, label, code, loading }: CodeSquare): TemplateResult {
  return html`<div class="code-square">
    <strong>${name}</strong>
    ${
      code === null
        ? nothing
        : code === undefined
          ? html`<div class="code">${loading}</div>`
          : html`<div class="code" role="img" aria-label=${label}>${unsafeHTML(code)}</div>`
    }
  </div>`;
}
