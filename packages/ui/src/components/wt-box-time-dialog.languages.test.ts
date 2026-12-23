import { afterEach, describe, expect, it } from "vitest";
import {
  boxTimeWord,
  basqueBoxTimeWords,
  catalanBoxTimeWords,
  enBoxTimeWords,
  esBoxTimeWords,
  galicianBoxTimeWords,
  valencianBoxTimeWords,
  type BoxTimeWord,
} from "../i18n/box-time.js";
import { cleanup, mount } from "../test-helpers.js";
import type { WtBoxTimeDialog } from "./wt-box-time-dialog.js";
import "./wt-box-time-dialog.js";

afterEach(cleanup);

const languages = [
  { locale: "eu-ES", words: basqueBoxTimeWords },
  { locale: "en-GB", words: enBoxTimeWords },
  { locale: "es-ES", words: esBoxTimeWords },
  { locale: "ca-ES", words: catalanBoxTimeWords },
  {
    locale: "ca-ES-valencia",
    words: { ...catalanBoxTimeWords, ...valencianBoxTimeWords },
  },
  { locale: "gl-ES", words: galicianBoxTimeWords },
];

const matching = { kind: "ask", boxAt: 0, deviceAt: 0, differs: false } as const;
const different = { ...matching, differs: true, deviceAt: 120_000 };

describe.each(languages)("clock check in $locale", ({ locale, words }) => {
  function label(key: BoxTimeWord) {
    const text = words[key];
    expect(text, key).toMatch(/\S/);
    return text;
  }

  async function openDialog() {
    const dialog = (await mount(
      `<wt-box-time-dialog open locale="${locale}"></wt-box-time-dialog>`,
    )) as WtBoxTimeDialog;
    return dialog;
  }

  function choices(dialog: WtBoxTimeDialog) {
    const buttons = [...dialog.shadowRoot!.querySelectorAll("wt-button")];
    const labels = buttons.map((button) => button.textContent!.trim());
    expect(labels).toEqual([...new Set(labels)]);
    return { buttons, labels };
  }

  it("shows the selected language’s title and loading text", async () => {
    const dialog = await openDialog();
    const root = dialog.shadowRoot!;
    expect(root.querySelector("wt-dialog")!.heading).toBe(label("box_time.title"));
    expect(root.querySelector(".words p")!.textContent).toBe(label("box_time.loading"));
    expect(choices(dialog).labels).toEqual([label("box_time.close")]);
  });

  it("distinguishes the two readings and labels each choice when they differ", async () => {
    const dialog = await openDialog();
    dialog.view = different;
    await dialog.updateComplete;
    const root = dialog.shadowRoot!;
    expect(root.querySelector(".words p")!.textContent).toBe(label("box_time.important"));
    const clocks = [...root.querySelectorAll("dt")].map((term) => term.textContent);
    expect(clocks).toEqual([label("box_time.server_says"), label("box_time.device_says")]);
    expect(clocks[0]).not.toBe(clocks[1]);
    expect(root.querySelector(".question")!.textContent!.trim()).toBe(
      label("box_time.which_correct"),
    );
    const { buttons, labels } = choices(dialog);
    expect(
      Object.fromEntries(buttons.map((button, index) => [button.dataset.boxTime, labels[index]])),
    ).toEqual({
      close: label("box_time.close"),
      server: label("box_time.server"),
      device: label("box_time.device"),
      "both-wrong": label("box_time.both_wrong"),
    });
  });

  it("asks for confirmation with distinct negative and positive answers", async () => {
    const dialog = await openDialog();
    dialog.view = matching;
    await dialog.updateComplete;
    expect(dialog.shadowRoot!.querySelector(".question")!.textContent!.trim()).toBe(
      label("box_time.is_correct"),
    );
    expect(choices(dialog).labels).toEqual([
      label("box_time.close"),
      label("box_time.no"),
      label("box_time.yes"),
    ]);
  });

  it("shows the device correction prompt and the next check in the selected language", async () => {
    const dialog = await openDialog();
    dialog.view = { ...different, correcting: true, checkAgain: true };
    await dialog.updateComplete;
    expect(dialog.shadowRoot!.querySelector(".question")!.textContent!.trim()).toBe(
      label("box_time.correct_device"),
    );
    expect(choices(dialog).labels).toEqual([
      label("box_time.close"),
      label("box_time.check_again"),
    ]);
  });

  it("distinguishes checking again from signing in after a refusal", async () => {
    const dialog = await openDialog();
    dialog.view = { kind: "refused", text: "Clock unavailable", checkAgain: true, admin: true };
    await dialog.updateComplete;
    expect(choices(dialog).labels).toEqual([
      label("box_time.close"),
      label("box_time.check_again"),
      label("box_time.admin"),
    ]);
  });

  it("gives the host a confirmation and a separate message with one place for the new time", () => {
    const confirmed = boxTimeWord(locale, "box_time.confirmed");
    const changed = boxTimeWord(locale, "box_time.set_to");
    expect(confirmed).toBe(label("box_time.confirmed"));
    expect(confirmed).not.toContain("{after}");
    expect(changed).toBe(label("box_time.set_to"));
    expect(changed.match(/\{after\}/g)).toHaveLength(1);
    expect(changed.replace("{after}", "")).toMatch(/\S/);
  });
});

it("replaces the English fallback when a supported language is selected", async () => {
  const dialog = (await mount(
    '<wt-box-time-dialog open locale="fr-FR"></wt-box-time-dialog>',
  )) as WtBoxTimeDialog;
  dialog.view = different;
  await dialog.updateComplete;
  const root = dialog.shadowRoot!;
  expect(root.querySelector("wt-dialog")!.heading).toBe(enBoxTimeWords["box_time.title"]);
  expect(root.querySelector(".question")!.textContent!.trim()).toBe(
    enBoxTimeWords["box_time.which_correct"],
  );
  dialog.locale = "es-ES";
  await dialog.updateComplete;
  expect(root.querySelector("wt-dialog")!.heading).toBe(esBoxTimeWords["box_time.title"]);
  expect(root.querySelector(".question")!.textContent!.trim()).toBe(
    esBoxTimeWords["box_time.which_correct"],
  );
  expect(root.querySelector('[data-box-time="device"]')!.textContent).toBe(
    esBoxTimeWords["box_time.device"],
  );
});

it("uses the Valencian device name alongside the shared Catalan box name", () => {
  const device = boxTimeWord("ca-ES-valencia", "box_time.device");
  expect(device).not.toBe(catalanBoxTimeWords["box_time.device"]);
  expect(boxTimeWord("ca-ES-valencia", "box_time.server")).toBe(
    catalanBoxTimeWords["box_time.server"],
  );
});

it("names the box separately from the device in Basque", () => {
  expect(boxTimeWord("eu-ES", "box_time.server")).toBe("Waitron zerbitzaria");
  expect(boxTimeWord("eu-ES", "box_time.device")).toBe("Gailu hau");
});
