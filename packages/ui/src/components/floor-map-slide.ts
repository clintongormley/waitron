/** Where a slide was going: `to` px along, the room on `preview`'s side showing, then `done`. */
export interface SlideEnd {
  to: number;
  preview: number;
  done?: () => void;
}

/** A map's page slide, one at a time: a touch can hold it where it shows, and it can carry on from
 * there. A whole width takes `--wt-duration-page`; a shorter slide takes its share. */
export class PageSlide {
  #animation: Animation | undefined;
  #end: SlideEnd | null = null;
  #held: SlideEnd | null = null;
  #rest = 0;

  constructor(
    private readonly host: HTMLElement,
    private readonly content: () => HTMLElement,
  ) {}

  /** Slides the content from `offset` px to `end.to`, leaves it there with `move`, then calls
   * `end.done`; a cancelled or held slide does neither. Unless the slide is cancelled by the next
   * frame, as when `done` opened another page, the content then moves to rest. */
  run(offset: number, end: SlideEnd, move: (x: number) => void): void {
    this.cancel();
    const page =
      parseFloat(getComputedStyle(this.host).getPropertyValue("--wt-duration-page")) || 0;
    const animation = this.content().animate(
      [
        { transform: `translateX(${offset}px)` },
        { transform: end.to ? `translateX(${end.to}px)` : "none" },
      ],
      { duration: (page * Math.abs(end.to - offset)) / this.host.clientWidth, easing: "ease-out" },
    );
    this.#animation = animation;
    this.#end = end;
    animation.onfinish = () => {
      this.#animation = undefined;
      this.#end = null;
      move(end.to);
      this.#rest = requestAnimationFrame(() => move(0));
      end.done?.();
    };
  }

  /** Stops a running slide where it shows and keeps where it was going for {@link takeHeld}; the px
   * it shows at, or null when none was running. */
  hold(): number | null {
    if (this.#animation?.playState !== "running") return null;
    const shown = new DOMMatrixReadOnly(getComputedStyle(this.content()).transform).m41;
    const held = this.#end;
    this.cancel();
    this.#held = held;
    return shown;
  }

  get running(): boolean {
    return this.#animation?.playState === "running";
  }

  get holding(): boolean {
    return this.#held !== null;
  }

  get active(): boolean {
    return this.running || this.holding;
  }

  /** The preview's side of a running or held slide that has a `done` to call; 0 for any other. */
  get awayTo(): number {
    const end = this.#end ?? this.#held;
    return end?.done ? end.preview : 0;
  }

  /** How far from this room the next one `direction`'s way starts: past a room being slid away to. */
  entry(direction: -1 | 1): number {
    return direction * (this.awayTo === direction ? 2 : 1) * this.host.clientWidth;
  }

  /** Where the held slide was going, once; null when none is held. */
  takeHeld(): SlideEnd | null {
    const held = this.#held;
    this.#held = null;
    return held;
  }

  /** Stops the slide, and forgets a held one, without calling either back. */
  cancel(): void {
    cancelAnimationFrame(this.#rest);
    if (this.#animation) {
      // A finish event already queued still fires after `cancel`.
      this.#animation.onfinish = null;
      this.#animation.cancel();
    }
    this.#animation = undefined;
    this.#end = null;
    this.#held = null;
  }
}
