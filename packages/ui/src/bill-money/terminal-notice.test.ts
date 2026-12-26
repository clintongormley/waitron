import { nothing, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import { terminalNotice, type TerminalReply } from "./terminal-notice.js";

afterEach(cleanup);

it("keeps the current receipt's notice when the previous receipt answers late", async () => {
  const root = await mount("<section></section>");
  let answer!: (value: TerminalReply) => void;
  const earlier = new Promise<TerminalReply>((resolve) => {
    answer = resolve;
  });
  const api = {
    terminalRefund: async (id: string) =>
      id === "first" ? earlier : { notice: { name: "Ana", amount: "5.00" } },
  };
  render(terminalNotice(api, "first", "en"), root);
  render(terminalNotice(api, "second", "en"), root);
  await vi.waitFor(() =>
    expect(root.textContent).toContain("Ana is already refunding €5.00 on the separate terminal."),
  );
  answer({ notice: { name: "Pat", amount: "2.00" } });
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(root.textContent).toContain("Ana");
});

it("reports the amount once and clears it when the terminal step closes", async () => {
  const root = await mount("<section></section>");
  const terminalRefund = vi.fn(async () => ({ notice: null }));
  const step = () => terminalNotice({ terminalRefund }, "receipt", "en", "7.00", true);
  render(step(), root);
  render(step(), root);
  render(nothing, root);
  expect(terminalRefund.mock.calls).toEqual([
    ["receipt", "7.00", true],
    ["receipt", null, true],
  ]);
});
