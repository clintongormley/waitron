import { nothing } from "lit";
import { directive, Directive, PartType, type ElementPart, type PartInfo } from "lit/directive.js";

export const EARLY_PRESS_MS = 500;
/** The keys that press a button. */
const PRESS_KEYS = new Set(["Enter", " "]);

/** The button can be drawn where the previous step's button was, so a second tap or key meant for
 * that one would press it. A press that began early is ignored even when its click lands later, as
 * a held Space's does on release. A press that ends without its click because the pointer was
 * cancelled (a touch that becomes a scroll) or focus left the button (a key let go elsewhere) is
 * forgotten, so a later click with no press of its own counts. A new step can also put focus
 * straight onto its button, so the repeats of an Enter still held from the press before are
 * cancelled, however long it is held. */
class IgnoreEarlyPress extends Directive {
  #drawnAt = performance.now();
  #step: unknown;
  #installed = false;
  #earlyPress = false;

  constructor(part: PartInfo) {
    super(part);
    if (part.type !== PartType.ELEMENT) throw new Error("ignoreEarlyPress goes on an element");
  }

  /** A changed `step` starts the wait again on a button that stays drawn. */
  render(step?: unknown): typeof nothing {
    void step;
    return nothing;
  }

  override update(part: ElementPart, [step]: [unknown?]): typeof nothing {
    if (step !== this.#step) this.#drawnAt = performance.now();
    this.#step = step;
    if (this.#installed) return nothing;
    this.#installed = true;
    const early = () => performance.now() - this.#drawnAt < EARLY_PRESS_MS;
    const begin = (event: Event) => {
      if (event instanceof KeyboardEvent && event.repeat && event.key === "Enter")
        event.preventDefault();
      if (event instanceof KeyboardEvent && (event.repeat || !PRESS_KEYS.has(event.key))) return;
      this.#earlyPress = early();
    };
    const forget = () => (this.#earlyPress = false);
    part.element.addEventListener("pointerdown", begin, true);
    part.element.addEventListener("keydown", begin, true);
    part.element.addEventListener("pointercancel", forget, true);
    part.element.addEventListener(
      "focusout",
      (event) => {
        if (!part.element.contains((event as FocusEvent).relatedTarget as Node | null)) forget();
      },
      true,
    );
    part.element.addEventListener(
      "click",
      (event) => {
        if (!this.#earlyPress) return;
        this.#earlyPress = false;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      true,
    );
    return nothing;
  }
}

export const ignoreEarlyPress = directive(IgnoreEarlyPress);
