import { css } from "lit";

/** A refusal's own button, in a `refusal-action` box under the refusal's `formMessage`. */
export const refusalActionStyles = css`
  /* The line leaves 12px below itself; its own button stands 8px below. */
  .refusal-action {
    display: flex;
    margin-block: calc(-1 * var(--wt-space-1)) var(--wt-space-3);
  }
`;
