import type { BrowserCommand } from "vitest/node";

interface PlaywrightPage {
  context(): {
    newCDPSession(page: PlaywrightPage): Promise<{
      send(method: string, params?: object): Promise<unknown>;
      detach(): Promise<void>;
    }>;
  };
}

type CdpSession = Awaited<ReturnType<ReturnType<PlaywrightPage["context"]>["newCDPSession"]>>;
const sessions = new WeakMap<PlaywrightPage, CdpSession>();

/** Playwright's `emulateMedia` has no reduced-transparency switch, so this asks Chromium over CDP;
 * `false` detaches the page's session, which drops the emulation with it. */
export const emulateReducedTransparency: BrowserCommand<[reduced: boolean]> = async (
  context,
  reduced,
) => {
  const { page } = context as unknown as { page: PlaywrightPage };
  await sessions.get(page)?.detach();
  sessions.delete(page);
  if (!reduced) return;
  const session = await page.context().newCDPSession(page);
  sessions.set(page, session);
  await session.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
  });
};
