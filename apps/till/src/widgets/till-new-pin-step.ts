import { MIN_PIN_LENGTH } from "@waitron/shared";

export class NewPinStep {
  #first: string | undefined;
  readonly #redraw: () => void;

  constructor(redraw: () => void) {
    this.#redraw = redraw;
  }

  get repeating(): boolean {
    return this.#first !== undefined;
  }

  advance(draft: string): { mismatch: true } | { pin: string } | undefined {
    if (draft.length < MIN_PIN_LENGTH) return;
    if (this.#first === undefined) {
      this.#first = draft;
      this.#redraw();
      return;
    }
    if (draft === this.#first) return { pin: draft };
    this.reset();
    return { mismatch: true };
  }

  reset(): void {
    this.#first = undefined;
    this.#redraw();
  }
}
