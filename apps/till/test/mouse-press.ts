import type { Frame, Page } from "playwright";
import type { BrowserCommand } from "vitest/node";

/** Moves the real mouse to the centre of `selector` and presses its button, leaving it held so the
 * test can change the page before `mouseUp` lets go. */
export const mouseDownOn: BrowserCommand<[selector: string]> = async (context, selector) => {
  const { page, frame } = context as unknown as { page: Page; frame(): Promise<Frame> };
  const box = await (await frame()).locator(selector).boundingBox();
  if (box === null) throw new Error(`Nothing visible for ${selector}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
};

/** Lets go of the real mouse's button where it is. */
export const mouseUp: BrowserCommand<[]> = async (context) => {
  await (context as unknown as { page: Page }).page.mouse.up();
};

export const mousePressCommands = { mouseDownOn, mouseUp };
