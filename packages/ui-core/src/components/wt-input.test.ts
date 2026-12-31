import { LitElement, html, nothing, type TemplateResult } from "lit";
import { commands, page, userEvent } from "vitest/browser";
import { expect, test, afterEach, vi } from "vitest";
import { cleanup, host, mount, mountInShadowRoot } from "../test-helpers.js";
import "./wt-button.js";
import "./wt-icon-button.js";
import { WtInput } from "./wt-input.js";

afterEach(cleanup);

class InputWithUnit extends WtInput {
  protected override get fieldDecoration() {
    const customLayout = this.hasAttribute("custom-layout");
    return {
      fieldClass: this.getAttribute("field-class") ?? undefined,
      inputPart: "amount",
      autocomplete: "off",
      placeholder: "0,00",
      extraDescriptionIds: ["unit"],
      endClass: customLayout ? "unit-end" : undefined,
      end: html`<span id="unit">kg</span>`,
    };
  }

  protected override renderFieldContents(
    label: TemplateResult | typeof nothing,
    input: TemplateResult,
    end: TemplateResult,
  ): TemplateResult {
    return html`<span class="amount">${label}${input}</span>${end}`;
  }
}
customElements.define("wt-input-with-unit-test", InputWithUnit);

test("a decorated input uses the subclass's layout and native input settings", async () => {
  const el = await mount(
    '<wt-input-with-unit-test label="Weight" name="weight" placeholder="0.00" autocomplete="on" custom-layout field-class="unit-field"></wt-input-with-unit-test>',
  );
  const root = el.shadowRoot!;
  expect(root.querySelector(".field.unit-field .amount label")?.getAttribute("for")).toBe("weight");
  const input = root.querySelector<HTMLInputElement>(
    '.field.unit-field .amount input[part="amount"]',
  )!;
  expect(input.id).toBe("weight");
  expect(input.placeholder).toBe("0,00");
  expect(input.autocomplete).toBe("off");
  expect(root.querySelector(".field.unit-field > slot.unit-end")).not.toBeNull();
});

test("a custom end slot is visible without space reserved for an overlay", async () => {
  const el = await mount("<wt-input-with-unit-test custom-layout></wt-input-with-unit-test>");
  const field = el.shadowRoot!.querySelector(".field")!;
  expect(field.classList.contains("has-end")).toBe(false);
  expect(field.querySelector("slot.unit-end #unit")?.checkVisibility()).toBe(true);
});

test("a decorated input describes its end fallback after its hint and error", async () => {
  const el = await mount(
    '<wt-input-with-unit-test label="Weight" hint="Net weight" error="Enter weight"></wt-input-with-unit-test>',
  );
  const root = el.shadowRoot!;
  const input = root.querySelector("input")!;
  const descriptions = input.getAttribute("aria-describedby")!.split(" ");
  expect(descriptions.map((id) => root.getElementById(id)?.textContent?.trim())).toEqual([
    "Net weight",
    "Enter weight",
    "kg",
  ]);
  const end = root.querySelector<HTMLSlotElement>('.field.has-end > slot.end[name="end"]')!;
  expect(end.querySelector("#unit")?.checkVisibility()).toBe(true);
});

function parts(el: HTMLElement) {
  const root = el.shadowRoot!;
  return {
    field: root.querySelector<HTMLElement>(".field")!,
    label: root.querySelector<HTMLLabelElement>("label")!,
    input: root.querySelector<HTMLInputElement>("input")!,
  };
}

test("exposes the native input as a CSS part", async () => {
  const el = await mount('<wt-input type="number" name="minutes"></wt-input>');
  const { input } = parts(el);
  expect(input.part.contains("native")).toBe(true);
  expect(input.type).toBe("number");
});

test("outlined search clears with one change and leaves focus ready to type", async () => {
  const el = await mount(
    '<wt-input type="search" variant="outlined" placeholder="Find drinks" clear-label="Clear drinks search"></wt-input>',
  );
  const { input } = parts(el);
  expect(input.getAttribute("aria-label")).toBe("Find drinks");
  const clear = page.getByRole("button", { name: "Clear drinks search" });
  expect(clear.query()).toBeNull();
  await userEvent.fill(page.elementLocator(input), "Coffee");
  const changes = vi.fn();
  el.addEventListener("wt-change", changes);
  expect(clear.elements()).toHaveLength(1);
  await userEvent.click(clear);
  expect(input.value).toBe("");
  expect(clear.query()).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(input);
  expect(changes).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { value: "" } }),
  );
});

test.each([
  ["light", "rgb(125, 131, 144)"],
  ["dark", "rgb(122, 130, 145)"],
])("outlined search has a visible border, text and icons in %s", async (theme, border) => {
  const el = await mount(
    '<wt-input type="search" variant="outlined" placeholder="Find drinks" clear-label="Clear search"></wt-input>',
  );
  host.setAttribute("data-theme", theme);
  const { field, input } = parts(el);
  const iconWidth = (selector: string) =>
    el
      .shadowRoot!.querySelector(selector)
      ?.shadowRoot?.querySelector("path")
      ?.getBoundingClientRect().width ?? 0;

  expect.soft(getComputedStyle(field).borderColor).toBe(border);
  expect.soft(getComputedStyle(input, "::placeholder").fontSize).toBe("16px");
  expect.soft(iconWidth(".search-icon")).toBeGreaterThanOrEqual(18);
  expect.soft(iconWidth(".search-icon")).toBeLessThanOrEqual(20);

  await userEvent.fill(page.elementLocator(input), "Coffee");
  expect.soft(getComputedStyle(input).fontSize).toBe("16px");
  expect.soft(iconWidth(".clear-search wt-icon")).toBeCloseTo(14, 0);
});

test("an outlined search's hint takes --wt-search-hint-font-size, and its typed text keeps its own size", async () => {
  const el = await mount(
    '<wt-input type="search" variant="outlined" placeholder="Find drinks" clear-label="Clear search"></wt-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  expect(getComputedStyle(input, "::placeholder").fontSize).toBe("16px");
  el.style.setProperty("--wt-search-hint-font-size", "13px");
  expect(getComputedStyle(input, "::placeholder").fontSize).toBe("13px");
  expect(getComputedStyle(input).fontSize).toBe("16px");
});

test("the outlined search magnifier grows with browser text size", async () => {
  const el = await mount(
    '<wt-input type="search" variant="outlined" placeholder="Find drinks" clear-label="Clear search"></wt-input>',
  );
  const glass = el.shadowRoot!.querySelector("wt-icon")!;
  await glass.updateComplete;
  const path = glass.shadowRoot!.querySelector("path")!;
  const original = path.getBoundingClientRect().width;
  const rootStyle = document.documentElement.style;
  const previous = rootStyle.fontSize;
  try {
    rootStyle.fontSize = "32px";
    expect(path.getBoundingClientRect().width).toBeCloseTo(original * 2);
  } finally {
    rootStyle.fontSize = previous;
  }
});

test("disabled outlined search keeps the regular disabled outline", async () => {
  const el = await mount(
    '<wt-input type="search" variant="outlined" placeholder="Find drinks" clear-label="Clear search" disabled></wt-input>',
  );
  host.style.setProperty("--wt-color-border", "rgb(11, 12, 13)");
  host.style.setProperty("--wt-color-field-line", "rgb(31, 32, 33)");
  const style = getComputedStyle(parts(el).field);
  expect(style.borderColor).toBe("rgb(11, 12, 13)");
  expect(style.borderStyle).toBe("dashed");
});

test("search Escape clears once and bubbles when empty or composing", async () => {
  const el = await mount(
    '<wt-input type="search" variant="outlined" clear-label="Clear search" value="Coffee"></wt-input>',
  );
  const { input } = parts(el);
  const keydown = vi.fn();
  host.addEventListener("keydown", keydown);
  const changes = vi.fn();
  el.addEventListener("wt-change", changes);
  input.focus();
  const escape = { key: "Escape", composed: true, bubbles: true, cancelable: true };
  const composing = new KeyboardEvent("keydown", { ...escape, isComposing: true });
  const finishingComposition = new KeyboardEvent("keydown", escape);
  Object.defineProperty(finishingComposition, "keyCode", { value: 229 });
  for (const event of [composing, finishingComposition]) {
    expect(input.dispatchEvent(event)).toBe(true);
    expect(input.value).toBe("Coffee");
  }
  expect(keydown).toHaveBeenCalledTimes(2);
  const clearingKey = vi.fn<(event: KeyboardEvent) => void>();
  input.addEventListener("keydown", clearingKey, { once: true });
  await userEvent.keyboard("{Escape}");
  expect(clearingKey.mock.calls[0]?.[0].defaultPrevented).toBe(true);
  expect(input.value).toBe("");
  expect(changes).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { value: "" } }),
  );
  expect(keydown).toHaveBeenCalledTimes(2);
  await userEvent.keyboard("{Escape}");
  expect(keydown).toHaveBeenCalledTimes(3);
  expect(changes).toHaveBeenCalledOnce();
});

async function screenshotPixel(x: number, y: number): Promise<string> {
  const png = await page.screenshot({ save: false });
  const image = await createImageBitmap(
    new Blob([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))], { type: "image/png" }),
  );
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  const scale = image.width / window.innerWidth;
  const [r, g, b] = context.getImageData(Math.floor(x * scale), Math.floor(y * scale), 1, 1).data;
  image.close();
  return `rgb(${r}, ${g}, ${b})`;
}

test.each(["light", "dark"])(
  "an autofilled %s input keeps the field fill and bottom line",
  async (theme) => {
    const el = await mount(
      '<wt-input label="Email" name="email" autocomplete="username"></wt-input>',
    );
    host.setAttribute("data-theme", theme);
    host.style.setProperty("--wt-color-field-value", "rgb(31, 117, 186)");
    el.id = "autofill-probe";
    const { field, input } = parts(el);
    input.value = "owner@example.test";
    const plain = await mount('<wt-input label="Email" value="owner@example.test"></wt-input>');
    host.setAttribute("data-theme", theme);
    const plainField = parts(plain).field;
    await (
      commands as typeof commands & {
        forceAutofillPseudoState: (hostId: string) => Promise<void>;
      }
    ).forceAutofillPseudoState(el.id);
    expect(input.matches(":autofill")).toBe(true);
    const probe = document.createElement("span");
    probe.style.color = getComputedStyle(field).getPropertyValue("--wt-color-field-value").trim();
    document.body.appendChild(probe);
    expect(getComputedStyle(input).webkitTextFillColor).toBe(getComputedStyle(probe).color);

    const rect = field.getBoundingClientRect();
    const x = rect.left + 4;
    const plainRect = plainField.getBoundingClientRect();
    const line = await screenshotPixel(x, rect.bottom - 1);
    const plainLine = await screenshotPixel(plainRect.left + 4, plainRect.bottom - 1);
    expect(line).toBe(plainLine);
    expect(await screenshotPixel(x, rect.top + rect.height / 2)).toBe(
      getComputedStyle(field).backgroundColor,
    );
    probe.remove();
  },
);

test("an autofilled field disabled afterwards keeps its muted value", async () => {
  const el = await mount('<wt-input label="Email" name="email" disabled></wt-input>');
  el.id = "disabled-autofill-probe";
  const { field, input } = parts(el);
  input.value = "owner@example.test";
  await (
    commands as typeof commands & {
      forceAutofillPseudoState: (hostId: string) => Promise<void>;
    }
  ).forceAutofillPseudoState(el.id);
  expect(input.matches(":autofill")).toBe(true);
  const probe = document.createElement("span");
  probe.style.color = getComputedStyle(field).getPropertyValue("--wt-color-text-muted").trim();
  document.body.appendChild(probe);
  expect(getComputedStyle(input).webkitTextFillColor).toBe(getComputedStyle(probe).color);
  probe.remove();
});

async function settle(el: HTMLElement): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await (el as LitElement).updateComplete;
}

test("renders its label", async () => {
  const el = await mount('<wt-input label="Weight"></wt-input>');
  expect(el.shadowRoot!.querySelector("label")?.textContent?.trim()).toBe("Weight");
});

test("its value uses the body size and its floated label stays small", async () => {
  const el = await mount('<wt-input label="Weight" value="1.25"></wt-input>');
  expect(getComputedStyle(el.shadowRoot!.querySelector("input")!).fontSize).toBe("14px");
  expect(getComputedStyle(el.shadowRoot!.querySelector("label")!).fontSize).toBe("12px");
});

test("associates the label with the input so it has an accessible name", async () => {
  const el = await mount('<wt-input label="Weight"></wt-input>');
  const label = el.shadowRoot!.querySelector("label")!;
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.id).not.toBe("");
  expect(label.htmlFor).toBe(input.id);
});

test("forwards a semantic name and autocomplete purpose to the native input", async () => {
  const el = await mount(
    '<wt-input label="Email" name="email" autocomplete="username"></wt-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.name).toBe("email");
  expect(input.autocomplete).toBe("username");
  expect(input.id).toBe("email");
});

test("a password field that names no autocomplete purpose is marked new-password", async () => {
  const el = await mount('<wt-input label="API key" name="apiKey" type="password"></wt-input>');
  expect(parts(el).input.getAttribute("autocomplete")).toBe("new-password");
});

test("a search field that names no autocomplete purpose is marked off", async () => {
  const el = await mount('<wt-input label="Search" name="search" type="search"></wt-input>');
  expect(parts(el).input.getAttribute("autocomplete")).toBe("off");
});

test("an explicit autocomplete purpose wins over the password and search defaults", async () => {
  const password = await mount(
    '<wt-input label="Password" name="password" type="password" autocomplete="current-password"></wt-input>',
  );
  const search = await mount(
    '<wt-input label="Search" name="search" type="search" autocomplete="on"></wt-input>',
  );
  expect(parts(password).input.getAttribute("autocomplete")).toBe("current-password");
  expect(parts(search).input.getAttribute("autocomplete")).toBe("on");
});

test("a text field that names no autocomplete purpose carries no autocomplete attribute", async () => {
  const el = await mount('<wt-input label="Name" name="partyName"></wt-input>');
  expect(parts(el).input.hasAttribute("autocomplete")).toBe(false);
});

test("forwards a maximum length to the native input, and sets none by default", async () => {
  const limited = await mount('<wt-input label="Name" name="partyName" maxlength="40"></wt-input>');
  const open = await mount('<wt-input label="Name"></wt-input>');
  expect(limited.shadowRoot!.querySelector("input")!.maxLength).toBe(40);
  expect(open.shadowRoot!.querySelector("input")!.hasAttribute("maxlength")).toBe(false);
});

test("marks a required field visibly and in the native input contract", async () => {
  const el = await mount('<wt-input label="Email" name="email" required></wt-input>');
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.required).toBe(true);
  expect(input.checkValidity()).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-required]")?.textContent).toBe("*");
});

test("links explanatory error text to the invalid native input", async () => {
  const el = await mount(
    '<wt-input label="Email" name="email" error="Enter a valid email address"></wt-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  const error = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.getAttribute("aria-describedby")).toBe(error.id);
  expect(error.textContent).toBe("Enter a valid email address");
});

test("exposes its error line as the error part, for a screen to align it", async () => {
  const el = await mount('<wt-input label="Tip" error="Enter a tip"></wt-input>');
  expect(el.shadowRoot!.querySelector('[part="error"]')!.textContent).toBe("Enter a tip");
});

test("describes the native input by its hint, then by any error", async () => {
  const el = await mount(
    '<wt-input label="Price" name="price" hint="Leave it empty to use the product price."></wt-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  const hint = el.shadowRoot!.querySelector<HTMLElement>("[data-hint]")!;
  expect(hint.textContent).toBe("Leave it empty to use the product price.");
  expect(hint.id).toMatch(/^wt-input-hint-\d+$/);
  expect(input.getAttribute("aria-describedby")).toBe(hint.id);
  expect(hint.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  el.setAttribute("error", "Enter a price");
  await (el as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const error = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(input.getAttribute("aria-describedby")).toBe(`${hint.id} ${error.id}`);
});

test("an input with no hint renders no hint description and is described by nothing", async () => {
  const el = await mount('<wt-input label="Price"></wt-input>');
  expect(el.shadowRoot!.querySelector("[data-hint]")).toBeNull();
  expect(el.shadowRoot!.querySelector("input")!.hasAttribute("aria-describedby")).toBe(false);
});

test("shows the hint inside the empty field as its placeholder when no placeholder is given", async () => {
  const el = await mount('<wt-input label="Price" hint="Leave it empty"></wt-input>');
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.getAttribute("placeholder")).toBe("Leave it empty");
  expect(input.matches(":placeholder-shown")).toBe(true);
});

test("an explicit placeholder wins over the hint, which still describes the field", async () => {
  const el = await mount(
    '<wt-input label="Price" placeholder="12.00" hint="Leave it empty"></wt-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  const hint = el.shadowRoot!.querySelector<HTMLElement>("[data-hint]")!;
  expect(input.getAttribute("placeholder")).toBe("12.00");
  expect(hint.textContent).toBe("Leave it empty");
  expect(input.getAttribute("aria-describedby")).toBe(hint.id);
});

test("keeps help text visible and associated with the input after entry", async () => {
  const el = await mount(
    '<wt-input label="Weight" placeholder="0.0" help-text="Enter the weight before packing."></wt-input>',
  );
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.placeholder).toBe("0.0");
  await userEvent.fill(page.elementLocator(input), "1.5");
  const help = el.shadowRoot!.querySelector<HTMLElement>("[data-hint]");
  expect(help?.textContent).toBe("Enter the weight before packing.");
  expect(help!.getBoundingClientRect().height).toBeGreaterThan(1);
  expect(input.getAttribute("aria-describedby")).toBe(help!.id);
  expect(help!.getAttribute("part")).toBe("help-text");
});

test("draws no hint line: the description is visually hidden and takes no room", async () => {
  const hinted = await mount(
    '<wt-input label="Price" hint="Leave it empty to use the product price."></wt-input>',
  );
  const plain = await mount('<wt-input label="Price"></wt-input>');
  const hint = hinted.shadowRoot!.querySelector<HTMLElement>("[data-hint]")!;
  expect(hint.hasAttribute("part")).toBe(false);
  const box = hint.getBoundingClientRect();
  expect(box.width).toBeLessThanOrEqual(1);
  expect(box.height).toBeLessThanOrEqual(1);
  const style = getComputedStyle(hint);
  expect(style.position).toBe("absolute");
  expect(style.overflow).toBe("hidden");
  expect(style.clip).toBe("rect(0px, 0px, 0px, 0px)");
  expect(style.whiteSpace).toBe("nowrap");
  expect(hinted.getBoundingClientRect().height).toBe(plain.getBoundingClientRect().height);
});

test("cuts a placeholder too long for the field with an ellipsis", async () => {
  const el = await mount('<wt-input label="Price" hint="Optional"></wt-input>');
  expect(getComputedStyle(el.shadowRoot!.querySelector("input")!).textOverflow).toBe("ellipsis");
});

test("a hint shown as the placeholder paints from the muted-text token", async () => {
  const el = await mount('<wt-input label="Price" hint="Optional"></wt-input>');
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  const input = el.shadowRoot!.querySelector("input")!;
  expect(getComputedStyle(input, "::placeholder").color).toBe("rgb(7, 8, 9)");
});

test("places field help beside the field box, nesting its button in neither the label nor the box", async () => {
  const el = await mount('<wt-input label="Email"><button slot="help">?</button></wt-input>');
  const label = el.shadowRoot!.querySelector("label")!;
  const slot = el.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="help"]')!;
  expect(label.contains(slot)).toBe(false);
  expect(el.shadowRoot!.querySelector(".field")!.contains(slot)).toBe(false);
  expect(slot.assignedElements()[0]?.textContent).toBe("?");
});

test("places an end action inside the field and only reserves space while it exists", async () => {
  const el = await mount('<wt-input label="Password"><button slot="end">Show</button></wt-input>');
  await new Promise((resolve) => setTimeout(resolve, 0));
  await (el as LitElement).updateComplete;

  const control = el.shadowRoot!.querySelector<HTMLElement>(".field")!;
  const input = el.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  const action = el.querySelector<HTMLButtonElement>('[slot="end"]')!;
  expect(control.classList.contains("has-end")).toBe(true);
  expect(action.getBoundingClientRect().right).toBeLessThanOrEqual(
    input.getBoundingClientRect().right,
  );
  expect(action.getBoundingClientRect().left).toBeGreaterThan(
    input.getBoundingClientRect().left + input.getBoundingClientRect().width / 2,
  );

  action.remove();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await (el as LitElement).updateComplete;
  expect(control.classList.contains("has-end")).toBe(false);
});

test("gives each unnamed instance a unique fallback id", async () => {
  const a = await mount('<wt-input label="Weight"></wt-input>');
  const b = await mount('<wt-input label="Price"></wt-input>');
  const inputA = a.shadowRoot!.querySelector("input")!;
  const inputB = b.shadowRoot!.querySelector("input")!;
  expect(inputA.id).not.toBe(inputB.id);
  // Pins down the unnamed fallback's actual "wt-input-N" shape, not just that two ids differ
  // from each other: a mutant that empties out the "wt-input" prefix argument still produces two
  // distinct (but wrongly-shaped) ids and would slip past a bare inequality check.
  expect(inputA.id).toMatch(/^wt-input-\d+$/);
  expect(inputB.id).toMatch(/^wt-input-\d+$/);
});

test("reflects the initial value into the native input", async () => {
  const el = await mount('<wt-input value="1.25"></wt-input>');
  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  expect(input.value).toBe("1.25");
});

async function mountPassword(endAction = "") {
  const field = (await mount(
    `<wt-input label="Password" name="password" autocomplete="current-password" type="password" value="correct horse">${endAction}</wt-input>`,
  )) as WtInput;
  field.passwordVisibility = {
    show: "Show password",
    hide: "Hide password",
    shown: "Password shown",
    hidden: "Password hidden",
  };
  await field.updateComplete;
  return { field, input: parts(field).input };
}

test("a long password stops before a caller's text button on a phone", async () => {
  const { field, input } = await mountPassword();
  host.style.width = "390px";
  field.value = "long password ".repeat(6);
  await field.updateComplete;
  input.focus();
  const original = textArea(input).right;
  const button = document.createElement("wt-button");
  button.slot = "end";
  button.setAttribute("variant", "ghost");
  button.textContent = "Show password";
  field.append(button);
  const checkSpace = async () => {
    await vi.waitFor(() => {
      const text = textArea(input);
      expect(text.right - text.left).toBeGreaterThan(40);
      expect(button.getBoundingClientRect().height).toBeLessThanOrEqual(
        input.getBoundingClientRect().height,
      );
      expect(text.right).toBeLessThan(button.getBoundingClientRect().left);
      expect(input.scrollWidth).toBeGreaterThan(input.clientWidth);
    });
  };
  await checkSpace();
  const action = button.getBoundingClientRect();
  const box = input.getBoundingClientRect();
  expect(action.top - box.top).toBeCloseTo(box.bottom - action.bottom);
  button.textContent = "Show current password";
  await checkSpace();
  button.style.fontSize = "32px";
  await checkSpace();
  button.remove();
  await vi.waitFor(() => expect(textArea(input).right).toBe(original));
  field.labelAbove = true;
  await field.updateComplete;
  expect(input.getBoundingClientRect().height).toBe(44);
});

test("reveals and masks the same password by pointer and keyboard without editing or submitting", async () => {
  const { field, input } = await mountPassword();
  const form = document.createElement("form");
  host.append(form);
  form.append(field);
  const changed = vi.fn();
  const submitted = vi.fn((event: Event) => event.preventDefault());
  form.addEventListener("wt-change", changed);
  form.addEventListener("submit", submitted);
  expect(input.type).toBe("password");
  input.focus();
  input.setSelectionRange(2, 5, "backward");
  const selection = () => [input.selectionStart, input.selectionEnd, input.selectionDirection];

  await page.getByRole("button", { name: "Show password", exact: true }).click();
  await vi.waitFor(() => expect(input.type).toBe("text"));
  expect(parts(field).input).toBe(input);
  expect([input.value, input.name, input.getAttribute("autocomplete")]).toEqual([
    "correct horse",
    "password",
    "current-password",
  ]);
  expect(selection()).toEqual([2, 5, "backward"]);
  expect(page.getByRole("status").element().textContent).toBe("Password shown");
  const buttonRoot = field.shadowRoot!.querySelector("wt-button")!.shadowRoot!;
  const button = buttonRoot.querySelector("button")!;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(input.type).toBe("password"));
  expect(selection()).toEqual([2, 5, "backward"]);
  expect(page.getByRole("status").element().textContent).toBe("Password hidden");
  expect(buttonRoot.activeElement).toBe(button);
  expect(input.value).toBe("correct horse");
  expect(changed).not.toHaveBeenCalled();
  expect(submitted).not.toHaveBeenCalled();
});

test("masks a password when its form replaces or clears it", async () => {
  const { field, input } = await mountPassword();
  for (const value of ["a replacement", ""]) {
    await page.getByRole("button", { name: "Show password", exact: true }).click();
    expect(input.type).toBe("text");
    field.value = value;
    await field.updateComplete;
    expect(input.type).toBe("password");
    expect(input.value).toBe(value);
    expect(page.getByRole("status").element().textContent).toBe("Password hidden");
  }
});

test("maskPassword masks an empty shown password, and says nothing of one never shown", async () => {
  const { field, input } = await mountPassword();
  field.value = "";
  field.maskPassword();
  await field.updateComplete;
  expect(page.getByRole("status").element().textContent).toBe("");
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  expect(input.type).toBe("text");
  field.maskPassword();
  await field.updateComplete;
  expect(input.type).toBe("password");
  expect(page.getByRole("status").element().textContent).toBe("Password hidden");
});

test("keeps edits visible until the person empties the field", async () => {
  const { input } = await mountPassword();
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  input.focus();
  await userEvent.keyboard("!");
  expect(input.type).toBe("text");
  expect(input.value).toContain("!");
  input.select();
  await userEvent.keyboard("{Backspace}");
  expect(input.value).toBe("");
  expect(input.type).toBe("password");
  expect(page.getByRole("status").element().textContent).toBe("Password hidden");
});

test("keeps a password shown when its form puts back its own form of what was typed", async () => {
  const { field, input } = await mountPassword();
  field.addEventListener("wt-change", () => (field.value = field.value.toUpperCase()));
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  input.focus();
  await userEvent.keyboard("x");
  await field.updateComplete;
  expect(input.value).toContain("X");
  expect(input.value).toBe(field.value);
  expect(input.type).toBe("text");
});

test("masks a password its form replaces once it has handled what was typed", async () => {
  const { field, input } = await mountPassword();
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  input.focus();
  await userEvent.keyboard("x");
  await field.updateComplete;
  expect(input.type).toBe("text");
  field.value = field.value.toUpperCase();
  await field.updateComplete;
  expect(input.type).toBe("password");
});

test("masks a password its form replaces with one the person typed before", async () => {
  const { field, input } = await mountPassword();
  input.focus();
  await userEvent.keyboard("x");
  const typed = field.value;
  for (const value of ["", typed]) {
    await page.getByRole("button", { name: "Show password", exact: true }).click();
    field.value = value;
    await field.updateComplete;
    expect(input.value).toBe(value);
    expect(input.type).toBe("password");
  }
});

test.each([
  ["empties what was typed", "x", ""],
  ["fills the field the person emptied", "{Backspace}", "a saved secret"],
])("masks a password when its form %s", async (_case, keys, replacement) => {
  const { field, input } = await mountPassword();
  field.addEventListener("wt-change", () => (field.value = replacement));
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  input.focus();
  input.select();
  await userEvent.keyboard(keys);
  await field.updateComplete;
  expect(input.value).toBe(replacement);
  expect(input.type).toBe("password");
});

test("masks a password while its form disables the field", async () => {
  const { field, input } = await mountPassword();
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  field.disabled = true;
  await field.updateComplete;
  expect(input.type).toBe("password");
  expect(page.getByRole("status").element().textContent).toBe("Password hidden");
  await expect
    .element(page.getByRole("button", { name: "Show password", exact: true }))
    .toBeDisabled();
});

test("stays masked when the visibility option is removed and restored", async () => {
  const { field, input } = await mountPassword();
  const text = field.passwordVisibility;
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  expect(input.type).toBe("text");
  field.passwordVisibility = undefined;
  await field.updateComplete;
  expect(input.type).toBe("password");
  field.passwordVisibility = text;
  await field.updateComplete;
  expect(input.type).toBe("password");
});

test("leaves the end slot empty when the opted-in field is a text or decimal input", async () => {
  const { field, input } = await mountPassword();
  field.type = "text";
  await field.updateComplete;
  expect(page.getByRole("button").query()).toBeNull();
  field.type = "password";
  field.decimalLocale = "en-GB";
  await field.updateComplete;
  expect(input.type).toBe("text");
  expect(page.getByRole("button").query()).toBeNull();
});

test("gives the caller's end action precedence and masks the password when it returns", async () => {
  const { field, input } = await mountPassword('<button slot="end">Other action</button>');
  const other = page.getByRole("button", { name: "Other action" });
  const show = page.getByRole("button", { name: "Show password", exact: true });
  const action = other.element();
  expect(show.query()).toBeNull();
  action.remove();
  await show.click();
  field.append(action);
  await expect.element(other).toBeVisible();
  expect(input.type).toBe("password");
  expect(page.getByRole("status").element().textContent).toBe("Password hidden");
});

test.each(["light", "dark"])(
  "paints the password eye with the %s theme's text colour",
  async (theme) => {
    const { field, input } = await mountPassword();
    host.setAttribute("data-theme", theme);
    host.style.setProperty("--wt-color-text", "rgb(24, 25, 26)");
    const show = page.getByRole("button", { name: "Show password", exact: true });
    const eye = field.shadowRoot!.querySelector("svg path")!;
    expect(getComputedStyle(eye).stroke).toBe("rgb(24, 25, 26)");
    const button = show.element();
    expect(
      input.getBoundingClientRect().right - parseFloat(getComputedStyle(input).paddingRight),
    ).toBeLessThanOrEqual(button.getBoundingClientRect().left);
    expect(field.shadowRoot!.querySelector("svg path:last-child")).toBeNull();
    await show.click();
    const slash = field.shadowRoot!.querySelector("svg path:last-child")!;
    expect(getComputedStyle(slash).stroke).toBe("rgb(24, 25, 26)");
  },
);

test("draws the password eye's slash only while the password is shown", async () => {
  const { field } = await mountPassword();
  const paths = () => [...field.shadowRoot!.querySelectorAll("wt-button svg path")];
  expect(paths()).toHaveLength(1);

  await page.getByRole("button", { name: "Show password", exact: true }).click();
  await vi.waitFor(() => expect(paths()).toHaveLength(2));
  const slash = paths()[1]!;
  expect.soft(slash.namespaceURI).toBe("http://www.w3.org/2000/svg");
  expect.soft(slash.getBoundingClientRect().width).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Hide password", exact: true }).click();
  await vi.waitFor(() => expect(paths()).toHaveLength(1));
});

test("select() selects the whole value of the native input", async () => {
  const el = (await mount(
    '<wt-input value="Bar printer"></wt-input>',
  )) as HTMLElementTagNameMap["wt-input"];
  el.select();
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(11);
});

test("emits wt-change with the new value", async () => {
  const el = await mount("<wt-input></wt-input>");
  let received: string | undefined;
  el.addEventListener("wt-change", (e) => {
    received = (e as CustomEvent<{ value: string }>).detail.value;
  });

  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  input.value = "2.50";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));

  expect(received).toBe("2.50");
});

test("wt-change bubbles and crosses shadow boundaries, so an ancestor outside a wrapping shadow root receives it", async () => {
  // Nesting wt-input inside a wrapper's own shadow root (mountInShadowRoot) and listening on
  // `document` — genuinely outside that shadow root — means flipping either bubbles or composed to
  // false stops the event from arriving here.
  const el = await mountInShadowRoot("<wt-input></wt-input>");
  let received: CustomEvent<{ value: string }> | undefined;
  document.addEventListener(
    "wt-change",
    (e) => {
      received = e as CustomEvent<{ value: string }>;
    },
    { once: true },
  );

  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  input.value = "3.00";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));

  expect(received?.detail.value).toBe("3.00");
});

test("does not leak the native input event outside the component", async () => {
  const el = await mount("<wt-input></wt-input>");
  let native = 0;
  host.addEventListener("input", () => native++);

  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));

  expect(native).toBe(0);
});

test("wires the invalid property to aria-invalid, not just the visual border", async () => {
  const valid = await mount("<wt-input></wt-input>");
  expect(valid.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid")).toBe("false");

  const invalid = await mount("<wt-input invalid></wt-input>");
  expect(invalid.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
});

test("invalid state paints the bottom line and the label from the danger token", async () => {
  const el = await mount('<wt-input label="Email" invalid></wt-input>');
  host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field, label } = parts(el);
  expect(getComputedStyle(field).boxShadow).toBe("rgb(13, 14, 15) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label).color).toBe("rgb(13, 14, 15)");
});

test("a disabled field paints its own paler fill, a dashed line and muted text, at full opacity", async () => {
  const el = await mount('<wt-input label="Name" value="Ann" disabled></wt-input>');
  host.style.setProperty("--wt-opacity-disabled", "0.3");
  host.style.setProperty("--wt-color-field-fill-disabled", "rgb(21, 22, 23)");
  host.style.setProperty("--wt-color-text-muted", "rgb(24, 25, 26)");
  host.style.setProperty("--wt-color-field-underline", "rgb(7, 7, 7)");
  const { field, input } = parts(el);
  expect(field.hasAttribute("data-disabled")).toBe(true);
  expect(getComputedStyle(field).backgroundColor).toBe("rgb(21, 22, 23)");
  expect(getComputedStyle(field, "::after").borderBottomStyle).toBe("dashed");
  expect(getComputedStyle(field, "::after").borderBottomColor).toBe("rgb(7, 7, 7)");
  expect(getComputedStyle(field).boxShadow).toBe("none");
  expect(getComputedStyle(input).color).toBe("rgb(24, 25, 26)");
  expect(getComputedStyle(input).opacity).toBe("1");
  expect(getComputedStyle(field).opacity).toBe("1");
});

test("is no wider than the field cap a container sets, and as wide as its container without one", async () => {
  const open = await mount('<wt-input label="Name"></wt-input>');
  host.style.width = "600px";
  expect(open.getBoundingClientRect().width).toBe(600);
  host.style.setProperty("--wt-field-max-width", "200px");
  expect(open.getBoundingClientRect().width).toBe(200);
  expect(open.shadowRoot!.querySelector("input")!.getBoundingClientRect().width).toBe(200);
});

test("meets the minimum tap target", async () => {
  const el = await mount("<wt-input></wt-input>");
  const input = el.shadowRoot!.querySelector("input") as HTMLInputElement;
  expect(input.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
});

test("focusing the host delegates focus to the inner input", async () => {
  // A POS needs "focus the quantity field" constantly — without delegatesFocus, calling
  // .focus() on the wt-input host leaves the inner <input> unfocused.
  const el = await mount("<wt-input></wt-input>");
  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("input"));
});

test("an input with no attributes set is a plain text field with no label or placeholder", async () => {
  const el = await mount("<wt-input></wt-input>");
  const input = el.shadowRoot!.querySelector("input")!;
  expect(el.shadowRoot!.querySelector("label")).toBeNull();
  expect(el.shadowRoot!.querySelector(".field-label")).toBeNull();
  // The rendered attribute, not input.type: the browser reports "text" for an empty type
  // attribute as well, so only the attribute tells a default-typed field from an untyped one.
  expect(input.getAttribute("type")).toBe("text");
  expect(input.getAttribute("placeholder")).toBe("");
});

test("an input with no end action hides the end slot and keeps the field ready to hold one", async () => {
  const el = await mount("<wt-input></wt-input>");
  const input = el.shadowRoot!.querySelector("input")!;
  const end = el.shadowRoot!.querySelector<HTMLElement>('slot[name="end"]')!;
  expect(getComputedStyle(end).display).toBe("none");
  // The end action is positioned against this wrapper, so it has to stay a positioned ancestor
  // even while empty.
  expect(getComputedStyle(input.parentElement!).position).toBe("relative");
});

test("gives each instance's error text an id of its own, distinct from every other instance's", async () => {
  const a = await mount('<wt-input error="Enter a valid email address"></wt-input>');
  const b = await mount('<wt-input error="Enter a valid email address"></wt-input>');
  const errorA = a.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  const errorB = b.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(errorA.id).not.toBe(errorB.id);
  // Pins the "wt-input-error-N" shape, not just that the two differ: emptying the prefix still
  // produces two distinct ids, so only the shape catches it. A bare "-3" is still addressable —
  // `CSS.escape` and an attribute selector both reach it — what it stops being is readable.
  expect(errorA.id).toMatch(/^wt-input-error-\d+$/);
  expect(errorB.id).toMatch(/^wt-input-error-\d+$/);
});

test("the placeholder paints from the muted-text token", async () => {
  const el = await mount('<wt-input label="Name" placeholder="Coffee"></wt-input>');
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  const input = el.shadowRoot!.querySelector("input")!;
  expect(getComputedStyle(input, "::placeholder").color).toBe("rgb(7, 8, 9)");
});

for (const type of ["text", "password"]) {
  test(`an empty ${type} field's resting label and typed text follow the body size`, async () => {
    const el = await mount(`<wt-input label="Name" type="${type}"></wt-input>`);
    const { field, label, input } = parts(el);
    expect(field.getAttribute("data-label")).toBe("rest");
    expect(getComputedStyle(label).fontSize).toBe("14px");
    host.style.setProperty("--wt-font-size-md", "15px");
    expect(getComputedStyle(input).fontSize).toBe("15px");
    expect(getComputedStyle(label).fontSize).toBe("15px");
  });
}

test("a labelled empty field with no hint is the field height tall, its label resting large and centred", async () => {
  const el = await mount('<wt-input label="Name"></wt-input>');
  host.style.setProperty("--wt-field-height", "70px");
  host.style.setProperty("--wt-font-size-md", "17px");
  const { field, label, input } = parts(el);
  expect(field.getBoundingClientRect().height).toBe(70);
  expect(field.getAttribute("data-label")).toBe("rest");
  expect(field.hasAttribute("data-compact")).toBe(false);
  expect(input.hasAttribute("aria-label")).toBe(false);
  expect(getComputedStyle(label).fontSize).toBe("17px");
  const fieldBox = field.getBoundingClientRect();
  const labelBox = label.getBoundingClientRect();
  expect(
    Math.abs(labelBox.top + labelBox.height / 2 - (fieldBox.top + fieldBox.height / 2)),
  ).toBeLessThanOrEqual(1);
});

for (const [what, attrs] of [
  ["a value", 'value="x"'],
  ["a hint", 'hint="h"'],
  ["a placeholder", 'placeholder="p"'],
  ...["date", "time", "datetime-local", "month", "week"].map((type) => [
    `type ${type}`,
    `type="${type}"`,
  ]),
] as const) {
  test(`with ${what}, the label floats small at the top`, async () => {
    const el = await mount(`<wt-input label="When" ${attrs}></wt-input>`);
    host.style.setProperty("--wt-font-size-sm", "11px");
    const { field, label } = parts(el);
    expect(field.getAttribute("data-label")).toBe("float");
    expect(getComputedStyle(label).fontSize).toBe("11px");
    expect(label.getBoundingClientRect().top).toBeLessThan(
      field.getBoundingClientRect().top + field.getBoundingClientRect().height / 2,
    );
  });
}

test("focusing an empty field floats its label and draws the focus line and label colour", async () => {
  const el = await mount('<wt-input label="Name"></wt-input>');
  host.style.setProperty("--wt-font-size-md", "17px");
  host.style.setProperty("--wt-font-size-sm", "11px");
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-label-focus", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field, label } = parts(el);
  expect(getComputedStyle(label).fontSize).toBe("17px");
  el.focus();
  expect(getComputedStyle(label).fontSize).toBe("11px");
  expect(getComputedStyle(field).boxShadow).toBe("rgb(1, 2, 3) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label).color).toBe("rgb(4, 5, 6)");
});

test("an active field is drawn focused without focus: label floated, focus line and label colour", async () => {
  const el = await mount('<wt-input label="Cash handed over"></wt-input>');
  host.style.setProperty("--wt-font-size-md", "17px");
  host.style.setProperty("--wt-font-size-sm", "11px");
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-label-focus", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-field-underline", "rgb(7, 7, 7)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  host.style.setProperty("--wt-field-line-width", "1px");
  const { field, label } = parts(el);
  expect(getComputedStyle(label).fontSize).toBe("17px");
  expect(getComputedStyle(field).boxShadow).toBe("rgb(7, 7, 7) 0px -1px 0px 0px inset");

  (el as WtInput).active = true;
  await (el as LitElement).updateComplete;

  expect(el.shadowRoot!.activeElement).toBeNull();
  expect(el.hasAttribute("active")).toBe(true);
  expect(getComputedStyle(label).fontSize).toBe("11px");
  expect(getComputedStyle(field).boxShadow).toBe("rgb(1, 2, 3) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label).color).toBe("rgb(4, 5, 6)");
});

test("an active invalid field keeps the danger line and label", async () => {
  const el = await mount('<wt-input label="Cash handed over" active invalid></wt-input>');
  host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-label-focus", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field, label } = parts(el);
  expect(getComputedStyle(field).boxShadow).toBe("rgb(13, 14, 15) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label).color).toBe("rgb(13, 14, 15)");
});

test("a focused input keeps its focus marking regardless of a dropdown-only state attribute", async () => {
  const el = await mount('<wt-input label="Name"></wt-input>');
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-label-focus", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field, label } = parts(el);
  field.setAttribute("data-open", "");
  el.focus();
  expect(getComputedStyle(field).boxShadow).toBe("rgb(1, 2, 3) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label).color).toBe("rgb(4, 5, 6)");
});

test("a field at rest draws its bottom line from the field-underline token at the resting width", async () => {
  const el = await mount('<wt-input label="Name"></wt-input>');
  host.style.setProperty("--wt-color-field-underline", "rgb(7, 7, 7)");
  host.style.setProperty("--wt-field-line-width", "1px");
  host.style.setProperty("--wt-color-field-fill", "rgb(8, 8, 8)");
  const { field } = parts(el);
  expect(getComputedStyle(field).boxShadow).toBe("rgb(7, 7, 7) 0px -1px 0px 0px inset");
  expect(getComputedStyle(field).backgroundColor).toBe("rgb(8, 8, 8)");
});

test("the focused native control leaves the focus indicator to the field box", async () => {
  const el = await mount('<wt-input label="Name"></wt-input>');
  const { input } = parts(el);
  input.focus();
  expect(input.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(input).outlineStyle).toBe("none");
});

test("a filled field adds one ring beside its editing line on keyboard navigation", async () => {
  const el = await mount('<wt-input label="Name" value="Coffee"></wt-input><button>Next</button>');
  const { field, input } = parts(el);
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  const style = getComputedStyle(field);
  const editingLine = "rgb(1, 2, 3) 0px -2px 0px 0px inset";

  await userEvent.click(page.elementLocator(input));
  expect(style.boxShadow).toBe(editingLine);
  expect(style.outlineStyle).toBe("none");
  await userEvent.keyboard("x");
  expect(input.value).toContain("x");
  expect(style.boxShadow).toBe(editingLine);
  expect(style.outlineStyle).toBe("none");

  for (const key of ["ArrowLeft", "Home", "End"]) {
    await userEvent.click(page.elementLocator(input));
    expect(style.outlineStyle).toBe("none");
    await userEvent.keyboard(`{${key}}`);
    expect(style.outlineStyle, key).toBe("solid");
  }

  await userEvent.tab();
  expect(document.activeElement).toBe(host.querySelector("button"));
  await userEvent.tab({ shift: true });
  expect(el.shadowRoot!.activeElement).toBe(input);
  expect(style.boxShadow).toBe(editingLine);
  expect(style.outlineStyle).toBe("solid");
  expect(getComputedStyle(input).outlineStyle).toBe("none");
});

test("a value set from code after the first render floats the label", async () => {
  const el = await mount('<wt-input label="Name"></wt-input>');
  const { field } = parts(el);
  expect(field.getAttribute("data-label")).toBe("rest");
  (el as HTMLElement & { value: string }).value = "Ann";
  await (el as LitElement).updateComplete;
  expect(field.getAttribute("data-label")).toBe("float");
});

test("typing into an empty field floats the label", async () => {
  const el = await mount('<wt-input label="Name"></wt-input>');
  const { field, input } = parts(el);
  input.value = "A";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await (el as LitElement).updateComplete;
  expect(field.getAttribute("data-label")).toBe("float");
});

test("an error marks the field invalid as the invalid property does", async () => {
  const el = await mount('<wt-input label="Email" error="Enter a valid email address"></wt-input>');
  const plain = await mount('<wt-input label="Email"></wt-input>');
  expect(parts(el).field.hasAttribute("data-invalid")).toBe(true);
  expect(parts(plain).field.hasAttribute("data-invalid")).toBe(false);
});

test("a focused invalid field keeps the danger line and label", async () => {
  const el = await mount('<wt-input label="Email" invalid></wt-input>');
  host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-label-focus", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  el.focus();
  const { field, label, input } = parts(el);
  expect(el.shadowRoot!.activeElement).toBe(input);
  expect(getComputedStyle(field).boxShadow).toBe("rgb(13, 14, 15) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label).color).toBe("rgb(13, 14, 15)");
});

test.each([
  ["light", "rgb(0, 115, 146)"],
  ["dark", "rgb(113, 207, 235)"],
])("marks keyboard focus on an invalid field in %s", async (theme, focusColour) => {
  const el = await mount(
    '<wt-input label="Email" value="owner" error="Enter a valid email address"></wt-input>',
  );
  host.setAttribute("data-theme", theme);
  const { field, input } = parts(el);
  const previous = document.createElement("button");
  host.prepend(previous);
  previous.focus();
  const resting = getComputedStyle(field);
  const dangerLine = resting.boxShadow;
  expect(resting.outlineStyle).toBe("none");

  await userEvent.tab();

  expect(el.shadowRoot!.activeElement).toBe(input);
  const focused = getComputedStyle(field);
  expect(focused.outlineStyle).toBe("solid");
  expect(focused.outlineColor).toBe(focusColour);
  expect(focused.boxShadow).toBe(dangerLine);

  host.style.setProperty("--wt-focus-ring", "3px solid rgb(31, 117, 186)");
  host.style.setProperty("--wt-focus-offset", "4px");
  expect(focused.outlineWidth).toBe("3px");
  expect(focused.outlineColor).toBe("rgb(31, 117, 186)");
  expect(focused.outlineOffset).toBe("4px");
});

test("typing in a clicked invalid field keeps its danger line and navigation restores the ring", async () => {
  const el = await mount('<wt-input label="Email" invalid></wt-input><button>Next</button>');
  const { field, input, label } = parts(el);
  const style = getComputedStyle(field);
  const dangerLine = style.boxShadow;
  await userEvent.click(page.elementLocator(label));
  expect(el.shadowRoot!.activeElement).toBe(input);
  expect(style.boxShadow).toBe(dangerLine);
  expect(style.outlineStyle).toBe("none");

  await userEvent.keyboard("x ");
  expect(input.value).toBe("x ");
  expect(style.boxShadow).toBe(dangerLine);
  expect(style.outlineStyle).toBe("none");
  await userEvent.keyboard("{ArrowLeft}");
  expect(style.outlineStyle).toBe("solid");
  await userEvent.click(page.elementLocator(input));
  expect(style.outlineStyle).toBe("none");

  await userEvent.tab();
  expect(document.activeElement).toBe(host.querySelector("button"));
  await userEvent.tab({ shift: true });
  expect(el.shadowRoot!.activeElement).toBe(input);
  expect(style.outlineStyle).toBe("solid");
});

test("the value paints from the field-value token", async () => {
  const el = await mount('<wt-input label="Name" value="Ann"></wt-input>');
  host.style.setProperty("--wt-color-text", "rgb(41, 42, 43)");
  host.style.setProperty("--wt-color-field-value", "rgb(31, 32, 33)");
  expect(getComputedStyle(parts(el).input).color).toBe("rgb(31, 32, 33)");
});

test("hide-label draws no label, names the input by its label, and makes the field compact", async () => {
  const el = await mount('<wt-input label="Search" hide-label></wt-input>');
  host.style.setProperty("--wt-tap-min", "47px");
  const { field, input } = parts(el);
  expect(el.shadowRoot!.querySelector("label")).toBeNull();
  expect(input.getAttribute("aria-label")).toBe("Search");
  expect(field.hasAttribute("data-compact")).toBe(true);
  expect(field.getBoundingClientRect().height).toBe(47);
  expect(input.getBoundingClientRect().height).toBe(47);
});

test("a field with no label at all is compact and carries no accessible-name override", async () => {
  const el = await mount("<wt-input></wt-input>");
  host.style.setProperty("--wt-tap-min", "47px");
  const { field, input } = parts(el);
  expect(field.hasAttribute("data-compact")).toBe(true);
  expect(field.getBoundingClientRect().height).toBe(47);
  expect(input.hasAttribute("aria-label")).toBe(false);
});

test("an end action sits inside the field box at its trailing end, and the control leaves room for it", async () => {
  const el = await mount('<wt-input label="Password"><button slot="end">Show</button></wt-input>');
  await settle(el);
  const { field, input } = parts(el);
  const action = el.querySelector<HTMLButtonElement>('[slot="end"]')!;
  const fieldBox = field.getBoundingClientRect();
  const actionBox = action.getBoundingClientRect();
  expect(actionBox.right).toBeLessThanOrEqual(fieldBox.right);
  expect(actionBox.top).toBeGreaterThanOrEqual(fieldBox.top);
  expect(actionBox.bottom).toBeLessThanOrEqual(fieldBox.bottom);
  expect(actionBox.left).toBeGreaterThan(fieldBox.left + fieldBox.width / 2);
  expect(parseFloat(getComputedStyle(input).paddingRight)).toBeGreaterThanOrEqual(
    fieldBox.right - actionBox.left,
  );
});

test("a long label stops short of an end action", async () => {
  const el = await mount(
    `<wt-input label="${"Your current password, as you last set it ".repeat(3)}" value="x"><button slot="end">Show</button></wt-input>`,
  );
  host.style.width = "390px";
  await settle(el);
  const action = el.querySelector<HTMLButtonElement>('[slot="end"]')!;
  expect(parts(el).label.getBoundingClientRect().right).toBeLessThanOrEqual(
    action.getBoundingClientRect().left,
  );
});

test("field help sits outside the field box, at its trailing side and centred on it", async () => {
  const el = await mount('<wt-input label="Email"><button slot="help">?</button></wt-input>');
  const fieldBox = parts(el).field.getBoundingClientRect();
  const helpBox = el.querySelector("button")!.getBoundingClientRect();
  expect(helpBox.left).toBeGreaterThanOrEqual(fieldBox.right);
  expect(
    Math.abs(helpBox.top + helpBox.height / 2 - (fieldBox.top + fieldBox.height / 2)),
  ).toBeLessThanOrEqual(1);
});

test("a long label at phone width is cut with an ellipsis on one line", async () => {
  const long = "Customer name as it will appear on the simplified invoice and on the receipt "
    .repeat(2)
    .slice(0, 120);
  const el = await mount(`<wt-input label="${long}" value="Ann"></wt-input>`);
  host.style.width = "390px";
  const short = await mount('<wt-input label="Name" value="Ann"></wt-input>');
  host.style.width = "390px";
  const text = (input: HTMLElement) =>
    input.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
  const label = text(el);
  const field = parts(el).field;
  expect(long).toHaveLength(120);
  expect(getComputedStyle(label).textOverflow).toBe("ellipsis");
  expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
  expect(label.scrollHeight).toBe(text(short).scrollHeight);
  expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
    field.getBoundingClientRect().right,
  );
});

test("a long required label keeps its star visible at phone width", async () => {
  const long = "Customer name as it will appear on the simplified invoice and on the receipt "
    .repeat(2)
    .slice(0, 120);
  const el = await mount(`<wt-input label="${long}" value="Ann" required></wt-input>`);
  host.style.width = "390px";
  const labelBox = parts(el).label.getBoundingClientRect();
  const starBox = el.shadowRoot!.querySelector("[data-required]")!.getBoundingClientRect();
  expect(starBox.width).toBeGreaterThan(0);
  expect(starBox.left).toBeLessThan(labelBox.right);
  expect(starBox.right).toBeLessThanOrEqual(labelBox.right);
});

test("a disabled field is as tall as an enabled one, and a compact disabled one is the tap-target height", async () => {
  const enabled = await mount('<wt-input label="Name" value="Ann"></wt-input>');
  const disabled = await mount('<wt-input label="Name" value="Ann" disabled></wt-input>');
  const compact = await mount('<wt-input label="Search" hide-label disabled></wt-input>');
  host.style.setProperty("--wt-tap-min", "47px");
  expect(parts(disabled).field.getBoundingClientRect().height).toBe(
    parts(enabled).field.getBoundingClientRect().height,
  );
  expect(parts(compact).field.getBoundingClientRect().height).toBe(47);
});

test("a disabled field's label stays muted even when the field is invalid", async () => {
  const invalid = await mount('<wt-input label="Email" value="x" disabled invalid></wt-input>');
  host.style.setProperty("--wt-color-text-muted", "rgb(24, 25, 26)");
  const withError = await mount(
    '<wt-input label="Email" value="x" disabled error="Bad"></wt-input>',
  );
  host.style.setProperty("--wt-color-text-muted", "rgb(24, 25, 26)");
  expect(getComputedStyle(parts(invalid).label).color).toBe("rgb(24, 25, 26)");
  expect(getComputedStyle(parts(withError).label).color).toBe("rgb(24, 25, 26)");
});

test("a read-only field's native input is read-only, shows its value and floats its label", async () => {
  const el = await mount(
    '<wt-input label="Email" name="chosen-email" value="ann@example.com" readonly></wt-input>',
  );
  const { field, label, input } = parts(el);
  expect(input.readOnly).toBe(true);
  expect(input.disabled).toBe(false);
  expect(input.value).toBe("ann@example.com");
  expect(label.htmlFor).toBe(input.id);
  expect(field.getAttribute("data-label")).toBe("float");
  expect(field.hasAttribute("data-disabled")).toBe(false);
});

test("typing into a read-only field changes nothing and announces no change", async () => {
  const el = await mount('<wt-input label="Email" value="ann@example.com" readonly></wt-input>');
  let changes = 0;
  el.addEventListener("wt-change", () => changes++);
  const { input } = parts(el);
  input.focus();
  await userEvent.keyboard("xyz");
  expect(input.value).toBe("ann@example.com");
  expect((el as HTMLElement & { value: string }).value).toBe("ann@example.com");
  expect(changes).toBe(0);
});

test("a read-only field paints the editable field's fill, line and value colour, not the disabled ones", async () => {
  const el = await mount('<wt-input label="Email" value="ann@example.com" readonly></wt-input>');
  host.style.setProperty("--wt-color-field-fill", "rgb(8, 8, 8)");
  host.style.setProperty("--wt-color-field-fill-disabled", "rgb(21, 22, 23)");
  host.style.setProperty("--wt-color-field-underline", "rgb(7, 7, 7)");
  host.style.setProperty("--wt-field-line-width", "1px");
  host.style.setProperty("--wt-color-field-value", "rgb(31, 32, 33)");
  host.style.setProperty("--wt-color-text-muted", "rgb(24, 25, 26)");
  const { field, input } = parts(el);
  expect(getComputedStyle(field).backgroundColor).toBe("rgb(8, 8, 8)");
  expect(getComputedStyle(field).boxShadow).toBe("rgb(7, 7, 7) 0px -1px 0px 0px inset");
  expect(getComputedStyle(field, "::after").content).toBe("none");
  expect(getComputedStyle(input).color).toBe("rgb(31, 32, 33)");
  expect(getComputedStyle(input).cursor).not.toBe("not-allowed");
});

test("a read-only field holds an end action inside its box at the trailing end", async () => {
  const el = await mount(
    '<wt-input label="Email" value="ann@example.com" readonly><button slot="end">Edit</button></wt-input>',
  );
  await settle(el);
  const { field } = parts(el);
  const fieldBox = field.getBoundingClientRect();
  const actionBox = el.querySelector("button")!.getBoundingClientRect();
  expect(field.classList.contains("has-end")).toBe(true);
  expect(actionBox.right).toBeLessThanOrEqual(fieldBox.right);
  expect(actionBox.left).toBeGreaterThan(fieldBox.left + fieldBox.width / 2);
});

for (const locale of ["en", "es"]) {
  test(`decimal input displays ${locale} while forwarding exact dot decimals`, async () => {
    const el = await mount(
      `<wt-input decimal-locale="${locale}" value="0.125" name="portion"></wt-input>`,
    );
    const input = parts(el).input;
    expect(input.value).toBe(locale === "es" ? "0,125" : "0.125");
    expect(input.inputMode).toBe("decimal");
    for (const separator of [".", ","]) {
      let value = "";
      el.addEventListener(
        "wt-change",
        (event) => {
          value = (event as CustomEvent<{ value: string }>).detail.value;
        },
        { once: true },
      );
      input.value = `12${separator}34567890123456789`;
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await (el as LitElement).updateComplete;
      expect(value).toBe("12.34567890123456789");
      expect(input.value).toBe(locale === "es" ? "12,34567890123456789" : "12.34567890123456789");
    }
  });
}

for (const locale of ["en", "es"]) {
  test(`decimal input keeps the caret when localizing a separator in ${locale}`, async () => {
    const el = await mount(`<wt-input decimal-locale="${locale}" value="1250"></wt-input>`);
    const input = el.shadowRoot!.querySelector("input")!;
    input.focus();
    input.value = locale === "en" ? "12,50" : "12.50";
    input.setSelectionRange(3, 3);
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await (el as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    expect(input.value).toBe(locale === "en" ? "12.50" : "12,50");
    expect(input.selectionStart).toBe(3);
    expect(input.selectionEnd).toBe(3);
  });
}

test("an amount entered with a custom keypad keeps its editable decimal field with inputmode none", async () => {
  const el = await mount('<wt-input decimal-locale="es" inputmode="none"></wt-input>');
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.inputMode).toBe("none");
  input.focus();
  await userEvent.keyboard("3,5");
  expect(input.value).toBe("3,5");
  expect((el as WtInput).value).toBe("3.5");
});

test("decimal input uses a text control even when number type is requested", async () => {
  const el = await mount('<wt-input decimal-locale="es" type="number" value="6.50"></wt-input>');
  const input = parts(el).input;
  expect(input.type).toBe("text");
  expect(input.value).toBe("6,50");
});

test("a time input applies quarter-hour steps to the native control and clears them when unset", async () => {
  const el = await mount(
    '<wt-input label="Starts" name="startsAt" type="time" step="900"></wt-input>',
  );
  const input = parts(el).input;
  expect(input.step).toBe("900");
  input.value = "09:15";
  expect(input.validity.stepMismatch).toBe(false);
  input.value = "09:07";
  expect(input.validity.stepMismatch).toBe(true);
  el.removeAttribute("step");
  await (el as LitElement).updateComplete;
  expect(input.hasAttribute("step")).toBe(false);
  expect(input.validity.stepMismatch).toBe(false);
});

test("typed text scales with the body and respects larger inherited text", async () => {
  const rootStyle = document.documentElement.getAttribute("style");
  try {
    const el = await mount('<wt-input label="Value"></wt-input>');
    const control = el.shadowRoot!.querySelector("input")!;
    expect(getComputedStyle(control).fontSize).toBe("14px");
    document.documentElement.style.fontSize = "32px";
    expect(getComputedStyle(control).fontSize).toBe("28px");
    host.style.setProperty("--wt-font-size-md", "2rem");
    expect(getComputedStyle(control).fontSize).toBe("64px");
    el.style.fontSize = "72px";
    expect(getComputedStyle(control).fontSize).toBe("72px");
  } finally {
    if (rootStyle === null) document.documentElement.removeAttribute("style");
    else document.documentElement.setAttribute("style", rootStyle);
  }
});

test("an identifier field turns off autocorrect, the capital first letter and spellcheck", async () => {
  const el = await mount(
    '<wt-input label="Host" autocapitalize="none" autocorrect="off" spellcheck="false"></wt-input>',
  );
  const { input } = parts(el);
  expect(input.getAttribute("autocapitalize")).toBe("none");
  expect(input.getAttribute("autocorrect")).toBe("off");
  expect(input.getAttribute("spellcheck")).toBe("false");
  expect(input.spellcheck).toBe(false);
});

test("the same switches set as properties reach the input", async () => {
  const el = (await mount('<wt-input label="Host"></wt-input>')) as HTMLElement & {
    autocorrect: boolean;
  };
  el.spellcheck = false;
  el.autocorrect = false;
  el.autocapitalize = "none";
  await (el as unknown as LitElement).updateComplete;
  const { input } = parts(el);
  expect(input.getAttribute("autocapitalize")).toBe("none");
  expect(input.getAttribute("autocorrect")).toBe("off");
  expect(input.getAttribute("spellcheck")).toBe("false");
});

test("a plain field leaves autocorrect, capitals and spellcheck to the browser", async () => {
  const plain = await mount('<wt-input label="Name"></wt-input>');
  const on = await mount('<wt-input label="Name" autocorrect="on" spellcheck="true"></wt-input>');
  for (const el of [plain, on]) {
    const { input } = parts(el);
    expect(input.hasAttribute("autocapitalize")).toBe(false);
    expect(input.hasAttribute("autocorrect")).toBe(false);
    expect(input.hasAttribute("spellcheck")).toBe(false);
  }
});

test("an inherited value floats the label and comes back when the same explicit value is cleared", async () => {
  const el = (await mount('<wt-input label="Name"></wt-input>')) as WtInput;
  const { field, input } = parts(el);
  expect(field.dataset.label).toBe("rest");
  el.inherited = { value: "Kitchen", suffix: "inherited" };
  await el.updateComplete;
  expect(field.dataset.label).toBe("float");
  el.placeholder = "Example";
  el.hint = "Staff name";
  await el.updateComplete;
  const description = () =>
    input
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => el.shadowRoot!.getElementById(id)!.textContent!.trim());
  const arrow = () => el.shadowRoot!.querySelector('wt-icon[name="inherit"]');
  expect(input.value).toBe("");
  expect(input.placeholder).toBe("Kitchen");
  expect(arrow()?.checkVisibility()).toBe(true);
  expect(arrow()?.getAttribute("aria-hidden")).toBe("true");
  expect(description()).toEqual(["Staff name", "Kitchen inherited"]);

  el.value = "Kitchen";
  await el.updateComplete;
  expect(input.value).toBe("Kitchen");
  expect(arrow()?.checkVisibility() ?? false).toBe(false);
  expect(description()).toEqual(["Staff name"]);

  el.value = "";
  await el.updateComplete;
  expect(arrow()?.checkVisibility()).toBe(true);
  expect(description()).toEqual(["Staff name", "Kitchen inherited"]);

  el.inherited = { value: "Kitchen", suffix: "inherited", inTable: true };
  await el.updateComplete;
  expect(input.placeholder).toBe("Kitchen");
  expect(arrow()?.checkVisibility() ?? false).toBe(false);
  expect(description()).toEqual(["Staff name", "Kitchen inherited"]);

  el.inherited = { value: "", suffix: "inherited" };
  await el.updateComplete;
  expect(input.placeholder).toBe("Example");
  expect(arrow()?.checkVisibility() ?? false).toBe(false);
  expect(description()).toEqual(["Staff name"]);
});

test("an inheritance arrow leaves a partially typed native number clear", async () => {
  const el = (await mount('<wt-input label="Count" type="number"></wt-input>')) as WtInput;
  el.inherited = { value: "12" };
  await el.updateComplete;
  const { input } = parts(el);
  const arrow = el.shadowRoot!.querySelector('wt-icon[name="inherit"]');
  expect(arrow?.checkVisibility()).toBe(true);
  const withArrow = parseFloat(getComputedStyle(input).paddingInlineStart);
  input.focus();
  await userEvent.keyboard("-");
  expect(input.value).toBe("");
  expect(input.matches(":placeholder-shown")).toBe(false);
  expect(arrow?.checkVisibility()).toBe(false);
  expect(parseFloat(getComputedStyle(input).paddingInlineStart)).toBeLessThan(withArrow);
});

function setOutlinedTokens(): void {
  host.style.setProperty("--wt-tap-min", "47px");
  host.style.setProperty("--wt-radius-md", "9px");
  host.style.setProperty("--wt-field-line-width", "1px");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  host.style.setProperty("--wt-space-3", "13px");
  host.style.setProperty("--wt-space-2", "7px");
  host.style.setProperty("--wt-font-size-lg", "19px");
  host.style.setProperty("--wt-color-border", "rgb(31, 32, 33)");
  host.style.setProperty("--wt-color-bg", "rgb(34, 35, 36)");
  host.style.setProperty("--wt-color-primary", "rgb(37, 38, 39)");
  host.style.setProperty("--wt-color-danger", "rgb(40, 41, 42)");
  host.style.setProperty("--wt-color-text-muted", "rgb(43, 44, 45)");
  host.style.setProperty("--wt-color-text", "rgb(46, 47, 48)");
  host.style.setProperty("--wt-color-field-fill-disabled", "rgb(49, 50, 51)");
}

const OUTLINED_SEARCH =
  '<wt-input variant="outlined" label="Find a bill" placeholder="Number or amount"><wt-icon slot="start" name="inherit"></wt-icon></wt-input>';

test("the default variant is filled and reflected, and draws the filled look", async () => {
  const el = (await mount('<wt-input label="Name"></wt-input>')) as WtInput;
  setOutlinedTokens();
  host.style.setProperty("--wt-color-field-fill", "rgb(8, 8, 8)");
  expect(el.variant).toBe("filled");
  expect(el.getAttribute("variant")).toBe("filled");
  const { field, label } = parts(el);
  expect(label).not.toBeNull();
  expect(getComputedStyle(field).backgroundColor).toBe("rgb(8, 8, 8)");
  expect(getComputedStyle(field).borderTopStyle).toBe("none");
  expect(getComputedStyle(field).borderBottomLeftRadius).toBe("0px");
  expect(getComputedStyle(field).boxShadow).toMatch(/inset/);
  expect(el.shadowRoot!.querySelector('slot[name="start"]')).toBeNull();
});

test("the outlined look is a tap-height box with a line border on the page ground and no bottom line", async () => {
  const el = await mount(OUTLINED_SEARCH);
  setOutlinedTokens();
  const { field } = parts(el);
  const style = getComputedStyle(field);
  expect(field.getBoundingClientRect().height).toBe(47);
  expect(el.getBoundingClientRect().height).toBe(47);
  for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
    expect(style[`border${side}Width`]).toBe("1px");
    expect(style[`border${side}Style`]).toBe("solid");
    expect(style[`border${side}Color`]).toBe("rgb(31, 32, 33)");
  }
  for (const corner of ["TopLeft", "TopRight", "BottomLeft", "BottomRight"] as const) {
    expect(style[`border${corner}Radius`]).toBe("9px");
  }
  expect(style.backgroundColor).toBe("rgb(34, 35, 36)");
  expect(style.boxShadow).toBe("none");
  expect(getComputedStyle(field, "::after").content).toBe("none");
});

test("the outlined look draws no label but names its input by it", async () => {
  const el = await mount(OUTLINED_SEARCH);
  const { input } = parts(el);
  expect(el.shadowRoot!.querySelector("label")).toBeNull();
  expect(input.getAttribute("aria-label")).toBe("Find a bill");
  expect(input.placeholder).toBe("Number or amount");
});

test("the outlined start icon sits before the text, centred, at its size and hidden from screen readers", async () => {
  const el = await mount(OUTLINED_SEARCH);
  setOutlinedTokens();
  const { field, input } = parts(el);
  const icon = el.querySelector("wt-icon")!;
  await (icon as LitElement).updateComplete;
  const iconBox = icon.getBoundingClientRect();
  const fieldBox = field.getBoundingClientRect();
  expect(iconBox.width).toBe(19);
  expect(iconBox.height).toBe(19);
  expect(iconBox.left - fieldBox.left).toBe(1 + 13);
  expect(input.getBoundingClientRect().left - iconBox.right).toBe(7);
  expect(iconBox.top + iconBox.height / 2).toBeCloseTo(fieldBox.top + fieldBox.height / 2, 0);
  expect(icon.shadowRoot!.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
});

test("the outlined start icon is muted at rest and takes the text colour while focused", async () => {
  const el = await mount(OUTLINED_SEARCH);
  setOutlinedTokens();
  const icon = el.querySelector("wt-icon")!;
  expect(getComputedStyle(icon).color).toBe("rgb(43, 44, 45)");
  el.focus();
  expect(getComputedStyle(icon).color).toBe("rgb(46, 47, 48)");
});

test("a focused outlined field draws a thicker primary border without moving its text or growing", async () => {
  const el = await mount(OUTLINED_SEARCH);
  setOutlinedTokens();
  const { field, input } = parts(el);
  const restLeft = input.getBoundingClientRect().left;
  const restIcon = el.querySelector("wt-icon")!.getBoundingClientRect().left;
  el.focus();
  await userEvent.keyboard("{Home}");
  expect(input.matches(":focus-visible")).toBe(true);
  const style = getComputedStyle(field);
  for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
    expect(style[`border${side}Width`]).toBe("3px");
    expect(style[`border${side}Color`]).toBe("rgb(37, 38, 39)");
  }
  expect(style.boxShadow).toBe("none");
  expect(style.outlineStyle).toBe("none");
  expect(input.getBoundingClientRect().left).toBe(restLeft);
  expect(el.querySelector("wt-icon")!.getBoundingClientRect().left).toBe(restIcon);
  expect(field.getBoundingClientRect().height).toBe(47);
});

test("an active outlined field is drawn focused without focus: thicker primary border, text colour", async () => {
  const el = await mount(OUTLINED_SEARCH.replace("<wt-input ", "<wt-input active dashed "));
  setOutlinedTokens();
  const { field } = parts(el);
  expect(el.shadowRoot!.activeElement).toBeNull();
  const style = getComputedStyle(field);
  for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
    expect(style[`border${side}Width`]).toBe("3px");
    expect(style[`border${side}Color`]).toBe("rgb(37, 38, 39)");
    expect(style[`border${side}Style`]).toBe("solid");
  }
  expect(style.boxShadow).toBe("none");
  expect(getComputedStyle(el.querySelector("wt-icon")!).color).toBe("rgb(46, 47, 48)");
  expect(field.getBoundingClientRect().height).toBe(47);
});

test("an invalid outlined field paints its border from the danger token, thicker while focused", async () => {
  const el = await mount(OUTLINED_SEARCH.replace("<wt-input ", "<wt-input invalid "));
  setOutlinedTokens();
  const { field, input } = parts(el);
  expect(getComputedStyle(field).borderTopColor).toBe("rgb(40, 41, 42)");
  expect(getComputedStyle(field).borderTopWidth).toBe("1px");
  const restLeft = input.getBoundingClientRect().left;
  el.focus();
  expect(getComputedStyle(field).borderTopColor).toBe("rgb(40, 41, 42)");
  expect(getComputedStyle(field).borderTopWidth).toBe("3px");
  expect(input.getBoundingClientRect().left).toBe(restLeft);
});

test("a disabled outlined field keeps a one-line dashed border on the disabled fill with muted text", async () => {
  const el = await mount(OUTLINED_SEARCH.replace("<wt-input ", '<wt-input disabled value="12" '));
  setOutlinedTokens();
  const { field, input } = parts(el);
  const style = getComputedStyle(field);
  expect(style.backgroundColor).toBe("rgb(49, 50, 51)");
  expect(style.borderTopWidth).toBe("1px");
  expect(style.borderTopStyle).toBe("dashed");
  expect(style.borderTopColor).toBe("rgb(31, 32, 33)");
  expect(getComputedStyle(field, "::after").content).toBe("none");
  expect(getComputedStyle(input).color).toBe("rgb(43, 44, 45)");
});

test("a dashed outlined field draws a dashed border while empty and at rest, and a solid one once focused or filled", async () => {
  const el = (await mount(OUTLINED_SEARCH.replace("<wt-input ", "<wt-input dashed "))) as WtInput;
  setOutlinedTokens();
  const { field, input } = parts(el);
  const border = () => {
    const style = getComputedStyle(field);
    return [
      style.borderTopStyle,
      style.borderLeftStyle,
      style.borderTopColor,
      style.borderTopWidth,
    ];
  };
  expect(el.dashed).toBe(true);
  expect(border()).toEqual(["dashed", "dashed", "rgb(31, 32, 33)", "1px"]);
  el.focus();
  expect(border()).toEqual(["solid", "solid", "rgb(37, 38, 39)", "3px"]);
  await userEvent.keyboard("No onion");
  input.blur();
  expect(el.value).toBe("No onion");
  await el.updateComplete;
  expect(border()).toEqual(["solid", "solid", "rgb(31, 32, 33)", "1px"]);

  el.dashed = false;
  el.value = "";
  await el.updateComplete;
  expect(el.hasAttribute("dashed")).toBe(false);
  expect(border()[0]).toBe("solid");
});

test("dashed leaves an empty, resting field of the default variant with exactly the border it has without dashed", async () => {
  const el = (await mount('<wt-input dashed label="Name"></wt-input>')) as WtInput;
  setOutlinedTokens();
  const { field } = parts(el);
  const border = () =>
    [getComputedStyle(field), getComputedStyle(field, "::after")].flatMap((style) => [
      style.borderTopStyle,
      style.borderRightStyle,
      style.borderBottomStyle,
      style.borderLeftStyle,
      style.borderTopWidth,
      style.borderBottomWidth,
    ]);
  expect(el.variant).toBe("filled");
  expect(field.hasAttribute("data-empty")).toBe(true);
  const dashed = border();

  el.dashed = false;
  await el.updateComplete;
  expect(el.hasAttribute("dashed")).toBe(false);
  expect(dashed).toEqual(border());
  expect(dashed).not.toContain("dashed");
});

/** Where the input lays out its text: its box less its padding and border. */
function textArea(input: HTMLInputElement): { left: number; right: number } {
  const box = input.getBoundingClientRect();
  const style = getComputedStyle(input);
  return {
    left: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
    right: box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
  };
}

function expectApart(
  text: { left: number; right: number },
  other: { left: number; right: number },
  what: string,
): void {
  expect(Math.max(text.left, other.left), `${what} overlaps the text`).toBeGreaterThanOrEqual(
    Math.min(text.right, other.right),
  );
}

async function expectApartAtRestAndFocused(
  el: HTMLElement,
  decoration: () => Element,
  what: string,
): Promise<void> {
  const { input } = parts(el);
  expectApart(textArea(input), decoration().getBoundingClientRect(), what);
  el.focus();
  await settle(el);
  expectApart(textArea(input), decoration().getBoundingClientRect(), `${what} (focused)`);
}

test("an outlined field's text stops short of an end action", async () => {
  const el = await mount(
    OUTLINED_SEARCH.replace("</wt-input>", '<button slot="end">Clear</button></wt-input>'),
  );
  host.style.width = "320px";
  await settle(el);
  expect(parts(el).field.classList.contains("has-end")).toBe(true);
  await expectApartAtRestAndFocused(el, () => el.querySelector('[slot="end"]')!, "end action");
});

test("an outlined password field's text stops short of its visibility button", async () => {
  const el = (await mount(
    '<wt-input variant="outlined" label="Password" type="password" value="correct horse"></wt-input>',
  )) as WtInput;
  host.style.width = "320px";
  el.passwordVisibility = {
    show: "Show password",
    hide: "Hide password",
    shown: "Password shown",
    hidden: "Password hidden",
  };
  await settle(el);
  const button = () => el.shadowRoot!.querySelector(".end wt-button")!;
  expect(button().checkVisibility()).toBe(true);
  await expectApartAtRestAndFocused(el, button, "visibility button");
});

test("an outlined field's inherited arrow sits between its start icon and its text", async () => {
  const el = (await mount(OUTLINED_SEARCH)) as WtInput;
  host.style.width = "320px";
  el.inherited = { value: "Kitchen" };
  await settle(el);
  const arrow = () => el.shadowRoot!.querySelector('.inherit-cue wt-icon[name="inherit"]')!;
  const icon = el.querySelector('[slot="start"]')!;
  expect(arrow().checkVisibility()).toBe(true);
  expectApart(icon.getBoundingClientRect(), arrow().getBoundingClientRect(), "start icon");
  expect(arrow().getBoundingClientRect().left).toBeGreaterThan(icon.getBoundingClientRect().left);
  await expectApartAtRestAndFocused(el, arrow, "inherited arrow");
});

test.each(["light", "dark"])(
  "an outlined field's typed value paints from the text token (%s)",
  async (theme) => {
    const el = await mount(OUTLINED_SEARCH);
    host.setAttribute("data-theme", theme);
    host.style.setProperty("--wt-color-field-value", "rgb(31, 32, 33)");
    const { field, input } = parts(el);
    el.focus();
    await userEvent.keyboard("80.52");
    expect(input.value).toBe("80.52");
    const resolved = (token: string) => {
      const probe = document.createElement("span");
      probe.style.color = getComputedStyle(field).getPropertyValue(token).trim();
      host.appendChild(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    };
    expect(resolved("--wt-color-text")).not.toBe(resolved("--wt-color-field-value"));
    expect(getComputedStyle(input).color).toBe(resolved("--wt-color-text"));
  },
);

test("forwards the numeric keyboard hint to the text input without sanitizing its value", async () => {
  const el = await mount('<wt-input name="port" inputmode="numeric" value="09100"></wt-input>');
  const input = el.shadowRoot!.querySelector("input")!;
  expect(input.type).toBe("text");
  expect(input.inputMode).toBe("numeric");
  expect(input.value).toBe("09100");
});

test("a suggestion adds to the hint and leaves Undo usable when the editor clears the suggestion", async () => {
  const el = await mount(
    '<wt-input label="English" value="Soup" hint="Name" suggestion="Suggested"><wt-icon-button slot="end" label="Undo suggestion" icon="undo"></wt-icon-button></wt-input>',
  );
  host.style.setProperty("--wt-color-suggestion-fill", "rgb(211, 210, 209)");
  host.style.setProperty("--wt-color-suggestion-line", "rgb(100, 99, 98)");
  await settle(el);
  const { field, input } = parts(el);
  const undo = el.querySelector("wt-icon-button")!;
  const descriptions = () =>
    input
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => el.shadowRoot!.getElementById(id)!.textContent);
  expect(descriptions()).toEqual(["Name", "Suggested"]);
  expect(getComputedStyle(field).backgroundColor).toBe("rgb(211, 210, 209)");
  expect(getComputedStyle(field).boxShadow).toContain("rgb(100, 99, 98)");
  await vi.waitFor(() => expectApart(textArea(input), undo.getBoundingClientRect(), "Undo"));
  const space = getComputedStyle(input).paddingRight;
  const label = parts(el).label;
  const resting = getComputedStyle(label).color;
  input.focus();
  await vi.waitFor(() =>
    expect(getComputedStyle(field).boxShadow).not.toContain("rgb(100, 99, 98)"),
  );
  expect(getComputedStyle(label).color).toBe(resting);
  el.addEventListener("wt-change", () => el.removeAttribute("suggestion"));
  await userEvent.fill(page.elementLocator(input), "Soup edited");
  await settle(el);
  expect(descriptions()).toEqual(["Name"]);
  expect(getComputedStyle(field).backgroundColor).not.toBe("rgb(211, 210, 209)");
  expect(getComputedStyle(input).paddingRight).toBe(space);
  expect(undo.getBoundingClientRect().width).toBeGreaterThan(0);
  await userEvent.hover(undo);
  const tip = undo.shadowRoot!.querySelector(".icon-tooltip")!;
  expect(tip.getBoundingClientRect().right).toBeLessThanOrEqual(
    field.getBoundingClientRect().right,
  );
});

test("a disabled suggestion keeps the disabled underline", async () => {
  const el = await mount(
    '<wt-input disabled label="English" value="Soup" suggestion="Suggested"></wt-input>',
  );
  host.style.setProperty("--wt-color-field-underline", "rgb(11, 12, 13)");
  await settle(el);
  expect(getComputedStyle(parts(el).field, "::after").borderBottomColor).toBe("rgb(11, 12, 13)");
});
