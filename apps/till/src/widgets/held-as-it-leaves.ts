import { nothing } from "lit";
import { AsyncDirective, type ChildPart, directive } from "lit/async-directive.js";
import type { WtRowActions } from "@waitron/ui";

class HeldAsItLeaves extends AsyncDirective {
  #content: unknown;
  #shown: unknown;

  render(content: unknown): unknown {
    return content;
  }

  override update(part: ChildPart, [content]: [unknown]): unknown {
    this.#content = content;
    const gone =
      content === nothing
        ? (part.parentNode as Element).closest<WtRowActions>("wt-row-actions")?.sheetGone
        : undefined;
    if (gone === undefined) return (this.#shown = content);
    void gone.then(() => {
      if (this.#content === nothing) this.setValue((this.#shown = nothing));
    });
    return this.#shown;
  }
}

/** What a `wt-row-actions` sheet holds, for an owner that gives it `nothing` as soon as it closes:
 * the last content stays until the sheet has slid away. */
export const heldAsItLeaves = directive(HeldAsItLeaves);
