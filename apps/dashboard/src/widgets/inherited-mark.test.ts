import { html, LitElement, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { applyTokens } from "@waitron/ui";
import { inheritedMark, inheritedNote, inheritedNoteStyles } from "./inherited-mark.js";
import { computedColour } from "./test-helpers.js";

class InheritedMarkHost extends LitElement {
  static override styles = inheritedNoteStyles;
}
customElements.define("inherited-mark-host", InheritedMarkHost);

const host = document.createElement("inherited-mark-host") as InheritedMarkHost;
afterEach(() => {
  render(undefined, host.shadowRoot!);
  host.remove();
});

async function drawn(template: unknown): Promise<ShadowRoot> {
  applyTokens(host);
  document.body.append(host);
  await host.updateComplete;
  render(template, host.shadowRoot!);
  const mark = host.shadowRoot!.querySelector("dashboard-inherited-mark") as LitElement;
  await mark.updateComplete;
  return host.shadowRoot!;
}

const shownText = (mark: Element) =>
  `${mark.shadowRoot!.textContent}${mark.textContent}`.replace(/\s+/g, " ").trim();

it("draws a muted name after a mark hidden from screen readers", async () => {
  const root = await drawn(html`<span>Waiter 2, ${inheritedMark("Deli till")}</span>`);
  const mark = root.querySelector("dashboard-inherited-mark")!;
  expect(shownText(mark)).toBe("↳ Deli till");
  expect(mark.shadowRoot!.querySelector('[aria-hidden="true"]')!.textContent!.trim()).toBe("↳");
  const muted = computedColour(root, "var(--wt-color-text-muted)");
  expect(muted).not.toBe(getComputedStyle(root.querySelector("span")!).color);
  expect(getComputedStyle(mark).color).toBe(muted);
});

it("prints the sentence it is given as a muted note after the mark, spaced from the table", async () => {
  const root = await drawn(inheritedNote("the device takes it from its profile."));
  const note = root.querySelector("p")!;
  const mark = note.querySelector("dashboard-inherited-mark")!;
  expect(shownText(mark)).toBe("↳ the device takes it from its profile.");
  expect(getComputedStyle(mark).color).toBe(computedColour(root, "var(--wt-color-text-muted)"));
  const probe = document.createElement("div");
  probe.style.width = "var(--wt-space-2)";
  root.append(probe);
  expect(getComputedStyle(note).marginTop).toBe(getComputedStyle(probe).width);
  probe.remove();
  expect(getComputedStyle(note).marginBottom).toBe("0px");
});
