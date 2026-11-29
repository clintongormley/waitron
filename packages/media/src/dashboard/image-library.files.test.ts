import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyTokens, setContentLanguages } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { ImageApi } from "./client.js";
import type { ImageLibrary } from "./image-library.js";
import "./image-library.js";
let el: ImageLibrary;
beforeEach(() => {
  setLocale("en-GB");
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
});
afterEach(() => {
  el?.remove();
  setLocale("en");
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
});
async function setup() {
  const api = {
    listImages: vi.fn().mockResolvedValue({ images: [], total: 0 }),
    uploadImage: vi.fn().mockResolvedValue({
      image: { id: "one", filename: "one.png", names: { es: "Spicy potatoes" } },
      created: true,
    }),
  };
  el = document.createElement("dashboard-image-library");
  el.api = api as unknown as ImageApi;
  applyTokens(el);
  document.body.append(el);
  await el.updateComplete;
  return api;
}
async function choose(filename: string) {
  const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
    "wt-file-input[name=image-files]",
  );
  await field!.updateComplete;
  const input = field!.shadowRoot!.querySelector<HTMLInputElement>("input[name=image-files]")!;
  const data = new DataTransfer();
  const selected = new File(["photo"], filename, { type: "image/png" });
  data.items.add(selected);
  input.files = data.files;
  input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  return selected;
}
it.each([
  ["spicy-potatoes.jpg", "Spicy potatoes"],
  ["fried__squid.PNG", "Fried squid"],
  ["cake.v2-final.jpg", "Cake.v2 final"],
  ["árroz_negro.webp", "Árroz negro"],
  ["---.png", "---.png"],
  ["", "Photo"],
])("uploads %s as %s in the content default language", async (filename, want) => {
  const api = await setup();
  const selected = await choose(filename);
  await vi.waitFor(() =>
    expect(api.uploadImage).toHaveBeenCalledExactlyOnceWith(selected, { names: { es: want } }),
  );
});
