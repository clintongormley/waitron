import { css, unsafeCSS } from "lit";
import { CALENDAR_COLOUR_TOKENS } from "@waitron/ui";

/** Sets `--period-fill` and `--period-on-fill` on each `[data-colour]` element. */
export const periodColourStyles = css`
  ${unsafeCSS(
    Object.entries(CALENDAR_COLOUR_TOKENS)
      .map(
        ([colour, { fill, onFill }]) =>
          `[data-colour="${colour}"] { --period-fill: ${fill}; --period-on-fill: ${onFill}; }`,
      )
      .join("\n"),
  )}
`;

export const closedHatch = css`repeating-linear-gradient(
  135deg,
  var(--wt-color-surface),
  var(--wt-color-surface) var(--wt-space-1),
  var(--closed-hatch-stripe, var(--wt-color-border)) var(--wt-space-1),
  var(--closed-hatch-stripe, var(--wt-color-border)) var(--closed-hatch-cycle, var(--wt-space-2))
)`;
