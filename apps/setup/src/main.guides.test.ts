import { render } from "lit";
import { expect, it, vi } from "vitest";
import { currentLocale, setLocale } from "./i18n/t.js";

it("keeps the Setup draft and returns focus after reading a guide on the box", async () => {
  const host = document.createElement("div");
  host.id = "app";
  document.body.append(host);
  document.documentElement.setAttribute("data-box-guides", "");
  const locale = currentLocale();
  vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
  try {
    await import("./main.js");
    await vi.waitFor(() => expect(host.querySelector("setup-app")).toBeTruthy());
    setLocale("gl-ES");
    const draft = document.createElement("input");
    draft.value = "staff@example.test";
    const link = document.createElement("a");
    link.target = "_blank";
    link.href = "/help/gl/email#test-results";
    host.append(draft, link);
    const address = location.href;
    function open(type: string, options: MouseEventInit) {
      const event = new MouseEvent(type, { ...options, bubbles: true, cancelable: true });
      let handled = false;
      link.addEventListener(
        type,
        (e) => {
          handled = e.defaultPrevented;
          e.preventDefault();
        },
        { once: true },
      );
      link.dispatchEvent(event);
      return handled;
    }
    for (const options of [{}, { ctrlKey: true }, { button: 1 }]) {
      expect(open(options.button ? "auxclick" : "click", options)).toBe(true);
      const sheet = document.querySelector("waitron-guide-sheet")!;
      expect(sheet.href).toBe("/help/gl/email#test-results");
      expect(sheet.locale).toBe("gl-ES");
      expect(open("click", {})).toBe(true);
      expect(document.querySelectorAll("waitron-guide-sheet")).toHaveLength(1);
      sheet.dispatchEvent(new CustomEvent("guide-close"));
      expect(sheet.isConnected).toBe(false);
      expect(document.activeElement).toBe(link);
      expect(location.href).toBe(address);
      expect(draft.isConnected && draft.value).toBe("staff@example.test");
    }
    expect(open("auxclick", { button: 2 })).toBe(false);
    link.href = "/trust";
    expect(open("click", {})).toBe(false);
  } finally {
    render(null, host);
    host.remove();
    document.documentElement.removeAttribute("data-box-guides");
    setLocale(locale);
    vi.unstubAllGlobals();
  }
});
