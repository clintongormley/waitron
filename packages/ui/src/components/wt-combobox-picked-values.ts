import { css, html, type LitElement, type ReactiveController } from "lit";

export const pickedValuesStyles = css`
  .picked-values {
    display: block;
  }

  :host([stable-width]) .picked-values {
    contain: inline-size;
  }

  .picked-overflow {
    color: var(--wt-color-text-muted);
  }

  .picked-widths {
    position: absolute;
    inline-size: 0;
    block-size: 0;
    overflow: hidden;
    visibility: hidden;
  }

  .picked-widths > span {
    display: block;
    inline-size: max-content;
    text-wrap: nowrap;
  }
`;

function inheritedLanguage(element: Element): string | undefined {
  for (let node: Element | null = element; node;) {
    const language = node.getAttribute("lang");
    if (language) return language;
    const parent: Node | null = node.assignedSlot ?? node.parentNode;
    node = parent instanceof ShadowRoot ? parent.host : parent instanceof Element ? parent : null;
  }
  return undefined;
}

function listFormat(host: HTMLElement) {
  const language = inheritedLanguage(host);
  try {
    return new Intl.ListFormat(language, { type: "unit", style: "short" });
  } catch {
    return new Intl.ListFormat("en-GB", { type: "unit", style: "short" });
  }
}

export class PickedValues implements ReactiveController {
  #target?: HTMLElement;
  #names: string[] = [];
  #separator = ", ";
  #count = new Intl.NumberFormat(undefined, { signDisplay: "always" });
  #frame = 0;
  readonly #resized = new ResizeObserver(() => {
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#fit());
  });

  constructor(private readonly host: LitElement) {
    host.addController(this);
  }

  render(names: string[], nameId: string) {
    const format = listFormat(this.host);
    this.#names = names;
    this.#count = new Intl.NumberFormat(format.resolvedOptions().locale, { signDisplay: "always" });
    // The separator between the first two of three names leaves out the final conjunction.
    this.#separator =
      format.formatToParts(["A", "B", "C"]).find((part) => part.type === "literal")?.value ?? ", ";
    return {
      shown: html`<span class="picked-values"
        ><span class="picked-text"></span><span class="picked-overflow"></span
      ></span>`,
      widths: html`<span class="picked-widths">
        <span id=${nameId}>${names.join(this.#separator)}</span>
        <span class="picked-measure"></span>
      </span>`,
    };
  }

  hostConnected(): void {
    if (this.host.hasUpdated) this.hostUpdated();
  }

  hostDisconnected(): void {
    this.#resized.disconnect();
    cancelAnimationFrame(this.#frame);
    this.#target = undefined;
  }

  hostUpdated(): void {
    const target = this.host.renderRoot.querySelector<HTMLElement>(".picked-values");
    if (target !== this.#target) {
      this.#resized.disconnect();
      this.#target = target ?? undefined;
      if (target) {
        this.#resized.observe(target);
        this.#resized.observe(this.host.renderRoot.querySelector(".picked-widths > [id]")!);
      }
    }
    this.#fit();
  }

  #fit(): void {
    const target = this.#target;
    if (!target) return;
    const full = this.host.renderRoot.querySelector<HTMLElement>(".picked-widths > [id]")!;
    const measure = this.host.renderRoot.querySelector<HTMLElement>(".picked-measure")!;
    const width = target.getBoundingClientRect().width;
    let text = full.textContent!;
    let overflow = "";
    if (full.getBoundingClientRect().width > width) {
      text = "";
      overflow = this.#count.format(this.#names.length);
      let prefix = "";
      for (let index = 0; index < this.#names.length - 1; index++) {
        prefix += (index ? this.#separator : "") + this.#names[index]!;
        measure.textContent = prefix;
        if (measure.getBoundingClientRect().width > width) break;
        const remaining = this.#count.format(this.#names.length - index - 1);
        measure.textContent = `${prefix} ${remaining}`;
        if (measure.getBoundingClientRect().width <= width) {
          text = prefix;
          overflow = ` ${remaining}`;
        }
      }
    }
    target.querySelector(".picked-text")!.textContent = text;
    target.querySelector(".picked-overflow")!.textContent = overflow;
  }
}
