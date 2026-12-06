import { html, render, type LitElement } from "lit";
import { cdp } from "vitest/browser";
import { afterEach, expect, it } from "vitest";
import type { WtDataTable } from "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-data-table.js";
import { setLocale, t } from "../i18n/t.js";
import { inheritedMark, inheritedNote } from "./inherited-mark.js";
import { cleanupWidgets, computedColour, mountWidget } from "./test-helpers.js";

afterEach(() => {
  setLocale("en");
  cleanupWidgets();
});

async function drawn(template: unknown): Promise<HTMLElement> {
  const { host } = await mountWidget<HTMLDivElement>("div", {});
  render(template, host);
  for (const mark of host.querySelectorAll<LitElement>("dashboard-inherited-mark"))
    await mark.updateComplete;
  return host;
}

function spaceWidth(host: HTMLElement): string {
  const probe = document.createElement("div");
  probe.style.width = "var(--wt-space-2)";
  host.append(probe);
  const width = getComputedStyle(probe).width;
  probe.remove();
  return width;
}

const sharedCue = (mark: Element) => mark.shadowRoot!.querySelector('wt-icon[name="inherit"]');

it("draws the shared inherit arrow, hidden from screen readers, before a muted name", async () => {
  const host = await drawn(html`<span>Waiter 2, ${inheritedMark("Deli till")}</span>`);
  const mark = host.querySelector("dashboard-inherited-mark")!;
  expect(mark.textContent).toBe("Deli till");
  expect(mark.shadowRoot!.textContent).not.toContain("↳");
  const cue = sharedCue(mark)!;
  expect(cue.getAttribute("aria-hidden")).toBe("true");
  expect(cue.getAttribute("size")).toBe("sm");
  const muted = computedColour(mark.shadowRoot!, "var(--wt-color-text-muted)");
  expect(muted).not.toBe(getComputedStyle(host.querySelector("span")!).color);
  expect(getComputedStyle(mark).color).toBe(muted);
  expect(getComputedStyle(cue).color).toBe(muted);
});

it("says after the name, out of sight, that it comes from the profile", async () => {
  setLocale("es-ES");
  const host = await drawn(inheritedMark("Deli till"));
  const spoken = host
    .querySelector("dashboard-inherited-mark")!
    .shadowRoot!.querySelector<HTMLElement>("[data-test=spoken]")!;
  expect(spoken.textContent!.trim()).toBe(t("devices.from_profile"));
  expect(spoken.textContent!.trim()).toBe("del perfil");
  expect(spoken.getBoundingClientRect().width).toBeLessThanOrEqual(1);
});

it("keeps its look inside a data table's cell, where a screen reader reads which name is inherited", async () => {
  const { el: table } = await mountWidget<WtDataTable<{ id: string }>>("wt-data-table", {
    ariaLabel: "Readers",
    rows: [{ id: "r" }],
    columns: [
      {
        key: "usedBy",
        label: "Used by",
        cell: () => html`Bar till, ${inheritedMark("Terrace till")}`,
      },
    ],
  });
  await table.updateComplete;
  const mark = table.shadowRoot!.querySelector<LitElement>("dashboard-inherited-mark")!;
  await mark.updateComplete;
  const muted = computedColour(table.shadowRoot!, "var(--wt-color-text-muted)");
  expect(getComputedStyle(mark).color).toBe(muted);
  expect(getComputedStyle(sharedCue(mark)!).color).toBe(muted);

  const session = cdp();
  const frames = (await session.send("Page.getFrameTree" as never)) as {
    frameTree: { childFrames: { frame: { id: string } }[] };
  };
  const { nodes } = (await session.send(
    "Accessibility.getFullAXTree" as never,
    { frameId: frames.frameTree.childFrames[0]!.frame.id } as never,
  )) as { nodes: { role?: { value: string }; name?: { value: string } }[] };
  expect(
    nodes.filter((node) => node.role?.value === "cell").map((node) => node.name?.value),
  ).toEqual(["Bar till, Terrace till from the profile"]);
});

it("prints the sentence it is given as a muted note after the arrow, spaced from the table", async () => {
  const host = await drawn(inheritedNote("the device takes it from its profile."));
  const note = host.querySelector("dashboard-inherited-mark")!;
  expect(note.textContent).toBe("the device takes it from its profile.");
  expect(sharedCue(note)).not.toBeNull();
  expect(note.shadowRoot!.querySelector("[data-test=spoken]")).toBeNull();
  expect(getComputedStyle(note).color).toBe(
    computedColour(note.shadowRoot!, "var(--wt-color-text-muted)"),
  );
  expect(getComputedStyle(note).display).toBe("block");
  expect(getComputedStyle(note).marginTop).toBe(spaceWidth(host));
  expect(getComputedStyle(note).marginBottom).toBe("0px");
});
