import { unsafeHTML, type UnsafeHTMLDirective } from "lit/directives/unsafe-html.js";
import type { DirectiveResult } from "lit/directive.js";
import { dangerIconMarkup, type DangerIcon } from "./danger-icon-paths.js";

export type { DangerIcon } from "./danger-icon-paths.js";

/** Holds no text, so the words beside it are all of their element's text. */
export function dangerIcon(name: DangerIcon): DirectiveResult<typeof UnsafeHTMLDirective> {
  return unsafeHTML(dangerIconMarkup(name));
}
