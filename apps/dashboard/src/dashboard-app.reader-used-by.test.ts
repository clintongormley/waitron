import { afterEach, expect, it, vi } from "vitest";
import { setLocale } from "./i18n/t.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { mountReaderApp, reader, readyReaderEditor } from "./testing/reader-settings-fixture.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
});

// Device profiles opens on `venue.view`, and the server lists profiles only for `venue.configure`.
it.each([
  [["hardware.manage"], false],
  [["hardware.manage", "venue.view"], false],
  [["hardware.manage", "venue.configure"], false],
  [["hardware.manage", "venue.view", "venue.configure"], true],
] as const)(
  "the reader's Edit dialog for %j offers Device profiles: %s",
  async (permissions, shown) => {
    const { app } = await mountReaderApp({
      path: "/payments/reader/r1",
      permissions: [...permissions],
      readers: [{ ...reader, profiles: ["Waiter"] }],
    });
    const editor = await readyReaderEditor(app);
    expect(editor.querySelector("[data-test=reader-used-by-profiles]")).not.toBeNull();
    expect(editor.querySelector("[data-test=reader-device-profiles]") !== null).toBe(shown);
  },
);

it("centres the empty assignment across the reader's Used by section", async () => {
  const { app } = await mountReaderApp({ path: "/payments/reader/r1" });
  const editor = await readyReaderEditor(app);
  const section = editor.querySelector("[data-test=reader-used-by]")!;
  const empty = section.querySelector("[role=status]");
  expect(empty?.textContent?.trim()).toBe("None");
  expect(getComputedStyle(empty!).textAlign).toBe("center");
  expect(empty!.clientWidth).toBe(section.clientWidth);
});
