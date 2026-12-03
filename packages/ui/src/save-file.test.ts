import { afterEach, expect, it, vi } from "vitest";
import { saveFile, saveFileUrl } from "./save-file.js";

afterEach(() => vi.restoreAllMocks());

it("clicks a detached link once with the given filename and revokes its Blob URL", () => {
  const blob = new Blob(["report"]);
  const url = "blob:https://example.test/report";
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue(url);
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    expect(this.isConnected).toBe(false);
    expect(this.href).toBe(url);
    expect(this.download).toBe("report.txt");
    expect(revoke).not.toHaveBeenCalled();
  });

  saveFile(blob, "report.txt");

  expect(create).toHaveBeenCalledExactlyOnceWith(blob);
  expect(click).toHaveBeenCalledTimes(1);
  expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
});

it("removes the attached link and revokes its Blob URL when the click fails", () => {
  const error = new Error("Download failed");
  const url = "blob:https://example.test/report";
  vi.spyOn(URL, "createObjectURL").mockReturnValue(url);
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    expect(this.parentElement).toBe(document.body);
    throw error;
  });

  let thrown: unknown;
  try {
    saveFile(new Blob(["report"]), "report.txt", document.body);
  } catch (reason) {
    thrown = reason;
  }

  expect(thrown).toBe(error);
  expect(click.mock.contexts[0]).toHaveProperty("parentElement", null);
  expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
});

it("clicks an attached link with the supplied URL and filename and leaves the URL available", () => {
  const url = URL.createObjectURL(new Blob(["invoice"]));
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    expect(this.parentElement).toBe(document.body);
    expect(this.href).toBe(url);
    expect(this.download).toBe("invoice.pdf");
  });

  try {
    saveFileUrl(url, "invoice.pdf", document.body);

    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.contexts[0]).toHaveProperty("parentElement", null);
    expect(revoke).not.toHaveBeenCalled();
  } finally {
    URL.revokeObjectURL(url);
  }
});
