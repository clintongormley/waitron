import jsQR from "jsqr";
import { render } from "lit";
import { expect, it } from "vitest";
import { boxLabelAddress, drawBoxLabelQr, renderBoxLabel } from "./box-label.js";

it("renders a box label whose QR opens that box's switch page", async () => {
  const { code, name } = boxLabelAddress("https://box-41aa.waitron.local:8443/setup/done");
  const qr = await drawBoxLabelQr(code);
  const container = document.createElement("div");
  render(
    renderBoxLabel({ qr: "", name, code, note: "Scan if the main box fails" }, "Switch box"),
    container,
  );
  expect(container.querySelector("img")).toBeNull();
  render(
    renderBoxLabel({ qr, name, code, note: "Scan if the main box fails" }, "Switch box"),
    container,
  );
  const image = container.querySelector("img")!;
  await image.decode();
  expect(image.naturalWidth).toBe(320);
  expect(image.alt).toBe("Switch box");
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  expect(jsQR(pixels.data, pixels.width, pixels.height)?.data).toBe(
    "https://box-41aa.waitron.local:8443/handover/emergency",
  );
  expect(container.querySelector(".name")?.textContent).toBe("box-41aa.waitron.local");
  expect(container.querySelector("code")?.textContent).toBe(
    "https://box-41aa.waitron.local:8443/handover/emergency",
  );
  expect(container.querySelector("[data-test=label-words]")?.textContent).toBe(
    "Scan if the main box fails",
  );
});
