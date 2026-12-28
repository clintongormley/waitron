import { LitElement, html, nothing, render, type PropertyValues } from "lit";
import { property } from "lit/decorators.js";
import { afterEach, expect, it } from "vitest";
import * as ui from "./index.js";
import { cleanup, mount } from "./test-helpers.js";

class FeedbackHost extends LitElement {
  feedback?: ui.FormFeedback;
  @property({ attribute: false }) errors: Record<string, string> = {};
  @property({ type: Boolean }) showInvalid = false;
  @property({ attribute: false }) validationErrors: Record<string, string> = {};

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("errors")) this.feedback?.newRefusal();
  }

  override render() {
    return html`<output>${this.feedback?.attempted ? "attempted" : "quiet"}</output>
      <p>${Object.values(this.feedback?.remaining(this.errors) ?? this.errors).join(" | ")}</p>
      ${this.showInvalid ? html`<input aria-invalid="true" />` : nothing}
      <button
        ?disabled=${Object.keys(this.feedback?.validation(this.validationErrors) ?? {}).length > 0}
      >
        Save
      </button>`;
  }
}
customElements.define("test-form-feedback", FeedbackHost);
afterEach(cleanup);

async function mountFeedback(): Promise<FeedbackHost & { feedback: ui.FormFeedback }> {
  const host = (await mount("<test-form-feedback></test-form-feedback>")) as FeedbackHost & {
    feedback: ui.FormFeedback;
  };
  host.feedback = new ui.FormFeedback(host);
  return host;
}

it("repaints attempts and selectively clears refusals on edits, retries and reset", async () => {
  const host = await mountFeedback();
  host.errors = { name: "Taken name", email: "Taken email", _form: "Try again" };
  await host.updateComplete;
  const root = host.shadowRoot!;
  expect(root.querySelector("output")!.textContent).toBe("quiet");
  expect(root.querySelector("p")!.textContent).toBe("Taken name | Taken email | Try again");

  host.feedback.dismiss("name");
  await host.updateComplete;
  expect(root.querySelector("p")!.textContent).toBe("Taken email | Try again");
  host.feedback.press("_form");
  await host.updateComplete;
  expect(root.querySelector("output")!.textContent).toBe("attempted");
  expect(root.querySelector("p")!.textContent).toBe("Taken email");

  host.feedback.newRefusal();
  await host.updateComplete;
  expect(root.querySelector("output")!.textContent).toBe("attempted");
  expect(root.querySelector("p")!.textContent).toBe("Taken name | Taken email | Try again");
  host.feedback.dismiss("email");
  host.feedback.reset();
  await host.updateComplete;
  expect(root.querySelector("output")!.textContent).toBe("quiet");
  expect(root.querySelector("p")!.textContent).toBe("Taken name | Taken email | Try again");
  expect(host.feedback.remaining({ name: "", email: undefined })).toEqual({
    name: "",
    email: undefined,
  });
});

it("revives an identical refusal only when the caller receives a new object", async () => {
  const host = await mountFeedback();
  const errors = { name: "Taken name" };
  host.errors = errors;
  await host.updateComplete;
  host.feedback.dismiss("name");
  await host.updateComplete;
  expect(host.shadowRoot!.querySelector("p")!.textContent).toBe("");
  host.errors = errors;
  host.requestUpdate();
  await host.updateComplete;
  expect(host.shadowRoot!.querySelector("p")!.textContent).toBe("");
  host.errors = { name: "Taken name" };
  await host.updateComplete;
  expect(host.shadowRoot!.querySelector("p")!.textContent).toBe("Taken name");
});

it("waits for the host render before focusing a newly drawn field and returns it", async () => {
  const host = await mountFeedback();
  host.showInvalid = true;
  const focused = await host.feedback.focus(host.shadowRoot!);
  const input = host.shadowRoot!.querySelector("input")!;
  expect(input).not.toBeNull();
  expect(focused).toBe(input);
  expect(host.shadowRoot!.activeElement).toBe(input);
});

it("joins nonempty message parts in the caller's order", () => {
  expect(ui.bottomMessage(null, "", "Request refused.", "Correct the fields.", "")).toBe(
    "Request refused. Correct the fields.",
  );
});

it("joins the non-empty messages a space apart, keeping a template's link", () => {
  expect(ui.bottomMessage("One.", "", null, undefined, "Two.")).toBe("One. Two.");
  const drawn = document.createElement("div");
  render(ui.bottomMessage("One.", html`<a href="https://box.example">Two</a>.`), drawn);
  expect(drawn.textContent).toBe("One. Two.");
  expect(drawn.querySelector("a")?.getAttribute("href")).toBe("https://box.example");
});

it("keeps unshown refusals in order and adds one correction for marked fields", async () => {
  const { feedback } = await mountFeedback();
  const errors = {
    _form: "Request refused.",
    name: "Name required.",
    hiddenLanguage: "Translation missing.",
    empty: "",
    absent: undefined,
  };
  expect(feedback.message(errors, new Set(["name"]), "Correct the fields.")).toBe(
    "Request refused. Translation missing. Correct the fields.",
  );
  expect(feedback.message(errors, new Set(["name"]))).toBe("Request refused. Translation missing.");
  expect(feedback.message(errors, new Set(), "Correct the fields.")).toBe(
    "Request refused. Name required. Translation missing.",
  );
  expect(feedback.message({ empty: "", absent: undefined }, new Set(), "Correct the fields.")).toBe(
    "",
  );
});

it("counts each marked control once alongside unplaced refusals", async () => {
  const { feedback } = await mountFeedback();
  const errors = {
    form: "Request refused.",
    name: "Name required.",
    email: "Email refused.",
    hiddenLanguage: "Translation missing.",
  };
  const count = (n: number) => `Fields: ${n}.`;
  expect(feedback.message(errors, new Set(["name", "email", "name"]), count)).toBe(
    "Request refused. Translation missing. Fields: 2.",
  );
  expect(feedback.message({ form: "Request refused." }, new Set(), count)).toBe("Request refused.");
});

it("renews only the named dismissals and still renews every one when none is named", async () => {
  const host = await mountFeedback();
  host.errors = { refusal: "Request refused", field: "Name taken", other: "Try again" };
  await host.updateComplete;
  const root = host.shadowRoot!;
  host.feedback.dismiss("refusal", "field", "other");
  host.feedback.newRefusal("refusal");
  await host.updateComplete;
  expect(root.querySelector("p")!.textContent).toBe("Request refused");
  expect(host.feedback.shows("field")).toBe(false);
  expect(host.feedback.shows("other")).toBe(false);

  host.feedback.dismiss("refusal");
  host.feedback.newRefusal("field", "other");
  await host.updateComplete;
  expect(root.querySelector("p")!.textContent).toBe("Name taken | Try again");
  expect(host.feedback.shows("refusal")).toBe(false);

  host.feedback.dismiss("field", "other");
  host.feedback.newRefusal();
  await host.updateComplete;
  expect(root.querySelector("p")!.textContent).toBe("Request refused | Name taken | Try again");
});

it("repaints when a named renewal brings a dismissal back", async () => {
  const host = await mountFeedback();
  host.errors = { refusal: "Request refused" };
  await host.updateComplete;
  host.feedback.dismiss("refusal");
  await host.updateComplete;
  expect(host.shadowRoot!.querySelector("p")!.textContent).toBe("");
  host.feedback.newRefusal("refusal");
  await host.updateComplete;
  expect(host.shadowRoot!.querySelector("p")!.textContent).toBe("Request refused");
});

it("answers whether a key is shown, through dismissal, pressing and renewal", async () => {
  const { feedback } = await mountFeedback();
  expect(feedback.shows("refusal")).toBe(true);
  feedback.dismiss("refusal");
  expect(feedback.shows("refusal")).toBe(false);
  expect(feedback.shows("field")).toBe(true);
  feedback.press("field");
  expect(feedback.shows("field")).toBe(false);
  feedback.newRefusal("field");
  expect(feedback.shows("field")).toBe(true);
  expect(feedback.shows("refusal")).toBe(false);
  feedback.reset();
  expect(feedback.shows("refusal")).toBe(true);
});

it("disables Save for an edited numeric error on leaving until the value is repaired", async () => {
  const host = await mountFeedback();
  const feedback = host.feedback;
  const save = host.shadowRoot!.querySelector("button")!;
  const errors = {
    price: "Enter a valid price.",
    rate: "Enter a valid rate.",
    name: "Enter a name.",
  };
  host.validationErrors = errors;
  feedback.leaveNumber("rate");
  feedback.editNumber("price");
  await host.updateComplete;
  expect(save.disabled).toBe(false);
  expect(feedback.validation(errors)).toEqual({});
  feedback.leaveNumber("price");
  await host.updateComplete;
  expect(save.disabled).toBe(true);
  expect(feedback.validation(errors)).toEqual({ price: "Enter a valid price." });
  host.validationErrors = { rate: errors.rate, name: errors.name };
  await host.updateComplete;
  expect(save.disabled).toBe(false);
  feedback.reset();
  expect(feedback.validation(errors)).toEqual({});
  feedback.press();
  expect(feedback.validation(errors)).toEqual(errors);
});

it("keeps numeric feedback with the edited row until that row is forgotten", async () => {
  const { feedback } = await mountFeedback();
  feedback.editNumber("row-b");
  feedback.leaveNumber("row-b");
  const order = ["row-b", "row-a"];
  const errors = { "0": "Price for B", "1": "Price for A" };
  expect(feedback.validation(errors, (row) => order[Number(row)]!)).toEqual({ "0": "Price for B" });
  feedback.forgetNumber("row-b");
  expect(feedback.checksNumber("row-b")).toBe(false);
});

it("moves a numeric field's feedback to its new key and forgets the old key", async () => {
  const { feedback } = await mountFeedback();
  feedback.editNumber("line-1");
  feedback.leaveNumber("line-1");
  feedback.moveNumber("line-1", "line-0");
  expect(feedback.validation({ "line-0": "Rate is invalid", "line-1": "Rate is blank" })).toEqual({
    "line-0": "Rate is invalid",
  });
  feedback.moveNumber("line-1", "line-0");
  expect(feedback.checksNumber("line-0")).toBe(false);
});

it.each(["wt-input", "wt-textarea", "wt-combobox", "wt-number-stepper", "wt-file-input"])(
  "%s keeps a missing value invalid without reading an error sentence",
  async (tag) => {
    const field = (await mount(
      `<${tag} label="Name" required hint="Full name" error="${ui.EMPTY_REQUIRED}"></${tag}>`,
    )) as LitElement & { error: string };
    const root = field.shadowRoot!;
    const control = root.querySelector<HTMLElement>('[aria-invalid="true"]')!;
    expect(control.matches('[required], [aria-required="true"]')).toBe(true);
    expect(await ui.focusFirstInvalid(root)).toBe(control);
    expect(root.activeElement).toBe(control);
    expect(root.querySelector(".field[data-invalid]")).not.toBeNull();
    expect(root.querySelector("[data-error]")).toBeNull();
    expect(root.getElementById(control.getAttribute("aria-describedby")!)?.textContent).toBe(
      "Full name",
    );

    field.error = "Use a different name.";
    await field.updateComplete;
    expect(root.querySelector("[data-error]")?.textContent).toBe("Use a different name.");
    field.error = "";
    await field.updateComplete;
    expect(control.getAttribute("aria-invalid")).toBe("false");
    expect(root.querySelector("[data-error]")).toBeNull();
  },
);

it("omits missing values from the messages under the form", () => {
  expect(ui.bottomMessage(ui.EMPTY_REQUIRED, "Try again.")).toBe("Try again.");
});
