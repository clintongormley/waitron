import { afterEach, expect, test } from "vitest";
import { commands } from "vitest/browser";
import { cleanup, elementPixels, emulateForcedColours, host, mount } from "../test-helpers.js";
import "./wt-spinner.js";
import "./wt-button.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateColorScheme: (colorScheme: "light" | "dark" | null) => Promise<void>;
    emulateReducedMotion: (reducedMotion: "reduce" | "no-preference" | null) => Promise<void>;
  }
}

type Updating = HTMLElement & { updateComplete: Promise<unknown> };

afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
  await commands.emulateColorScheme(null);
  await commands.emulateReducedMotion(null);
});

function systemColour(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = name;
  host.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

async function inButton(attributes: string): Promise<{ spinner: Updating; text: string }> {
  const button = await mount(`<wt-button ${attributes} loading>Send</wt-button>`);
  const spinner = button.shadowRoot!.querySelector("wt-spinner") as Updating;
  await spinner.updateComplete;
  return { spinner, text: getComputedStyle(button.shadowRoot!.querySelector("button")!).color };
}

const subjects = {
  "a spinner on its own": async () => ({
    spinner: (await mount("<wt-spinner></wt-spinner>")) as Updating,
    text: systemColour("CanvasText"),
  }),
  "a loading primary button's spinner": () => inButton('variant="primary"'),
  "a loading, disabled primary button's spinner": () => inButton('variant="primary" disabled'),
  "a loading link button's spinner": () => inButton('variant="link"'),
};

const cases = (["light", "dark"] as const).flatMap((scheme) =>
  (["no-preference", "reduce"] as const).flatMap((motion) =>
    (Object.keys(subjects) as (keyof typeof subjects)[]).map(
      (subject) => [subject, scheme, motion] as const,
    ),
  ),
);

test.each(cases)(
  "in a contrast theme, %s draws its arc in the text's colour apart from its track (%s palette, motion: %s)",
  async (subject, scheme, motion) => {
    await commands.emulateColorScheme(scheme);
    await commands.emulateReducedMotion(motion);
    await emulateForcedColours("active");
    const { spinner, text } = await subjects[subject]();
    const ring = spinner.shadowRoot!.querySelector<HTMLElement>(".ring")!;
    for (const animation of ring.getAnimations()) {
      animation.pause();
      animation.currentTime = 0;
    }
    expect(getComputedStyle(ring).borderTopColor).toBe(text);

    const box = ring.getBoundingClientRect();
    // Shot around the ring, so a row at its very edge is never outside the picture.
    const at = await elementPixels(host);
    const middle = box.left + box.width / 2;
    const inside = at(middle, box.top + box.height / 2);
    const distance = (a: number[], b: number[]) =>
      Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
    // The ring may sit between whole pixels, so each edge is read as the pixel in its outer rows
    // that stands furthest from the inside.
    const edge = (from: number, step: number) =>
      [0.5, 1.5, 2.5]
        .map((d) => at(middle, from + step * d))
        .reduce((best, pixel) => (distance(pixel, inside) > distance(best, inside) ? pixel : best));
    const arc = edge(box.top, 1);
    const track = edge(box.bottom, -1);
    expect({
      arc,
      track,
      inside,
      arcAgainstTrack: distance(arc, track) > 40,
      arcAgainstInside: distance(arc, inside) > 40,
    }).toEqual({ arc, track, inside, arcAgainstTrack: true, arcAgainstInside: true });
  },
);

test("in a contrast theme, a working button's arc is named ButtonText, which Chromium's palettes paint as CanvasText", async () => {
  await emulateForcedColours("active");
  const { spinner } = await inButton('variant="primary"');
  expect(getComputedStyle(spinner).getPropertyValue("--wt-spinner-forced-arc")).toBe("ButtonText");
});
