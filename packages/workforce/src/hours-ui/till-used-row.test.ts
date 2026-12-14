import { html, render } from "lit";
import { describe, expect, it } from "vitest";
import { tillUsedRow } from "./till-used-row.js";

const at = "2026-11-26T15:52:00.000Z";

describe("tillUsedRow", () => {
  it("draws the label beside the till use's time on the work date", () => {
    const host = document.createElement("dl");
    render(tillUsedRow("Till used", { at, offsetMinutes: 60 }, "2026-11-26"), host);
    const row = host.querySelector(".time-row[data-till-use]")!;
    expect(row.querySelector("dt")!.textContent!.trim()).toBe("Till used");
    const time = row.querySelector("dd time")!;
    expect(time.textContent!.trim()).toBe("16:52");
    expect(time.getAttribute("datetime")).toBe(at);
  });

  it("marks a till use after the work date and draws what follows it inside the row", () => {
    const host = document.createElement("dl");
    render(
      tillUsedRow("Till used", { at, offsetMinutes: 60 }, "2026-11-25", html`<p>question</p>`),
      host,
    );
    const row = host.querySelector(".time-row")!;
    expect(row.querySelector("dd time")!.textContent!.trim()).toBe("16:52 (+1)");
    expect(row.lastElementChild!.outerHTML).toBe("<p>question</p>");
  });
});
