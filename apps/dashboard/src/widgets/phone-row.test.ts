import { LitElement, html } from "lit";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import "@waitron/ui/src/components/wt-data-table.js";
import { PhoneRows, phoneRow, phoneRowStyles } from "./phone-row.js";
import { cleanupWidgets, computedColour, mountWidget } from "./test-helpers.js";

afterEach(cleanupWidgets);

// The observer reports after a frame's layout, and the measuring waits one frame more.
const framesLater = async () => {
  for (let frame = 0; frame < 4; frame += 1)
    await new Promise((resolve) => requestAnimationFrame(resolve));
};

class PhoneRowHost extends LitElement {
  static override styles = phoneRowStyles;
  readonly phone = new PhoneRows(this);

  override render() {
    return html`<wt-data-table
      aria-label="Readers"
      ?wrap-to-fit=${this.phone.narrow}
      .rowCellParts=${() => "phone-row-cell"}
      .rows=${[{ id: "r" }]}
      .columns=${[
        {
          key: "summary",
          label: "Reader",
          cell: () =>
            phoneRow({ title: "Bar Solo", end: "Online · 82%", detail: "Seen now · Waiter 1" }),
        },
      ]}
    ></wt-data-table>`;
  }
}
customElements.define("test-phone-row-host", PhoneRowHost);

async function hosted(width: string) {
  const { el } = await mountWidget<PhoneRowHost>("test-phone-row-host", {});
  el.style.display = "block";
  el.style.width = width;
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const part = (name: string) =>
    table.shadowRoot!.querySelector<HTMLElement>(`[part~="phone-row-${name}"]`)!;
  return { el, table, part };
}

function tokenLength(host: Element, token: string): string {
  const probe = document.createElement("div");
  probe.style.width = `var(${token})`;
  host.shadowRoot!.append(probe);
  const width = getComputedStyle(probe).width;
  probe.remove();
  return width;
}

it("draws the title bold on the left, the end on the right and the detail muted and smaller under them", async () => {
  const { el, table, part } = await hosted("390px");
  await vi.waitFor(() => expect(el.phone.narrow).toBe(true));
  const title = part("title");
  const end = part("end");
  const detail = part("detail");
  expect([title.textContent, end.textContent, detail.textContent]).toEqual([
    "Bar Solo",
    "Online · 82%",
    "Seen now · Waiter 1",
  ]);
  expect(getComputedStyle(title).fontWeight).toBe("600");
  expect(getComputedStyle(end).fontWeight).toBe("400");
  const cell = title.closest("td")!;
  const box = cell.getBoundingClientRect();
  const padding = Number.parseFloat(tokenLength(el, "--wt-space-4"));
  expect(Math.round(end.getBoundingClientRect().right)).toBe(Math.round(box.right - padding));
  expect(end.getBoundingClientRect().top).toBeLessThan(detail.getBoundingClientRect().top);
  expect(detail.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    title.getBoundingClientRect().bottom,
  );
  expect(getComputedStyle(detail).color).toBe(
    computedColour(table.shadowRoot!, "var(--wt-color-text-muted)"),
  );
  expect(getComputedStyle(detail).fontSize).toBe(tokenLength(el, "--wt-font-size-sm"));
  expect(Math.round(title.getBoundingClientRect().left)).toBe(Math.round(box.left + padding));
  expect(getComputedStyle(cell).paddingTop).toBe(tokenLength(el, "--wt-space-3"));
});

it("marks the host while it is no wider than the dashboard's narrow width, hiding the headings from sight only", async () => {
  const { el, table } = await hosted("390px");
  await vi.waitFor(() => expect(el.phone.narrow).toBe(true));
  expect(el.hasAttribute("phone-rows")).toBe(true);
  const head = table.shadowRoot!.querySelector<HTMLElement>("thead")!;
  expect(head.getBoundingClientRect().height).toBeLessThanOrEqual(1);
  expect(getComputedStyle(head).display).not.toBe("none");
  expect(head.textContent).toContain("Reader");

  el.style.width = "49rem";
  await vi.waitFor(() => expect(el.phone.narrow).toBe(false));
  expect(el.hasAttribute("phone-rows")).toBe(false);
  expect(head.getBoundingClientRect().height).toBeGreaterThan(1);

  el.style.width = "48rem";
  await framesLater();
  expect(el.phone.narrow).toBe(true);
});

it("asks its host to draw again when the width crosses the line, and not otherwise", async () => {
  const { el } = await hosted("40rem");
  await vi.waitFor(() => expect(el.phone.narrow).toBe(true));
  const update = vi.spyOn(el, "requestUpdate");
  el.style.width = "30rem";
  await framesLater();
  expect(update).not.toHaveBeenCalled();
  el.style.width = "60rem";
  await vi.waitFor(() => expect(update).toHaveBeenCalled());
});

it("keeps its last answer while its host is hidden and has no width", async () => {
  const { el } = await hosted("60rem");
  el.style.display = "none";
  await framesLater();
  expect(el.phone.narrow).toBe(false);
  expect(el.hasAttribute("phone-rows")).toBe(false);
});

class RecordingHost extends PhoneRowHost {
  seen: boolean[] = [];
  override render() {
    this.seen.push(this.phone.narrow);
    return super.render();
  }
}
customElements.define("test-phone-row-recording-host", RecordingHost);

it("draws its first frame, and its first frame back on the page, at the width it is shown at", async () => {
  const box = document.createElement("div");
  box.style.width = "390px";
  document.body.append(box);
  onTestFinished(() => box.remove());
  const el = document.createElement("test-phone-row-recording-host") as RecordingHost;
  el.style.display = "block";
  box.append(el);
  await el.updateComplete;
  expect(el.seen).toEqual([true]);
  expect(el.hasAttribute("phone-rows")).toBe(true);

  box.style.width = "60rem";
  await vi.waitFor(() => expect(el.phone.narrow).toBe(false));
  el.remove();
  box.style.width = "390px";
  el.seen = [];
  box.append(el);
  await el.updateComplete;
  expect(el.seen).toEqual([true]);
});
