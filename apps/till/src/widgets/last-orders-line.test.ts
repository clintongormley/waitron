import { LitElement } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { baseStyles } from "@waitron/ui";
import { lastOrdersNote, lastOrdersNoteStyles } from "./last-orders-line.js";
import {
  cleanupWidgets,
  drawnLines,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  textRects,
} from "./test-helpers.js";

class NoteHost extends LitElement {
  static override styles = [baseStyles, lastOrdersNoteStyles];
  parts: string[] = [];
  override render() {
    return lastOrdersNote(this.parts, "line");
  }
}
customElements.define("last-orders-note-host", NoteHost);

const note = async (parts: string[], width: number) => {
  const { el } = await mountWidget<NoteHost>("last-orders-note-host", { parts });
  el.style.display = "block";
  el.style.width = `${width}px`;
  return { el, line: el.shadowRoot!.querySelector<HTMLElement>("[data-last-orders-note]")! };
};

afterEach(cleanupWidgets);

describe("lastOrdersNote", () => {
  it("never starts a line with a dot, from 160 to 420 pixels wide", async () => {
    const parts = ["Kitchen downstairs and Terrace grill closed", "Bar last orders in 8 min"];
    const font = await loadPhoneFont();
    try {
      const { el, line } = await note(parts, 400);
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      expect(line.textContent!.replace(/\s+/g, " ").trim()).toBe(parts.join(" · "));
      const broken: [number, string[]][] = [];
      for (let width = 160; width <= 420; width += 2) {
        el.style.width = `${width}px`;
        const lines = drawnLines(line);
        if (lines.some((text) => text.startsWith("·"))) broken.push([width, lines]);
      }
      expect(broken).toEqual([]);
    } finally {
      document.fonts.delete(font);
    }
  });

  it("keeps a part wider than the line inside it", async () => {
    const { line } = await note(["Kitchen closed", "Terracegrillandbarbecuelastordersin8min"], 200);
    const right = line.getBoundingClientRect().right;
    for (const part of line.querySelectorAll("span span")) {
      expect(part.getBoundingClientRect().right).toBeLessThanOrEqual(right);
      expect(Math.max(...textRects(part).map((box) => box.right))).toBeLessThanOrEqual(right);
    }
  });

  it("sets the clock level with the first line, whether the note takes one line or several", async () => {
    const middle = (box: DOMRect) => (box.top + box.bottom) / 2;
    for (const width of [400, 160]) {
      const { line } = await note(["Kitchen downstairs closed", "Bar last orders in 8 min"], width);
      const first = textRects(line.querySelector(".dot-part")!)[0]!;
      const icon = line.querySelector("wt-icon")!.getBoundingClientRect();
      expect(drawnLines(line).length > 1).toBe(width === 160);
      expect(Math.abs(middle(icon) - middle(first))).toBeLessThanOrEqual(1);
    }
  });
});
