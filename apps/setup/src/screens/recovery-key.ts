import { masterKeyFieldWords } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import { EMPTY_REQUIRED, type MasterKeyChangeDetail } from "@waitron/ui";
import "@waitron/ui/src/components/wt-master-key-input.js";

customElements.define(
  "setup-recovery-key",
  class extends HTMLElement {
    connectedCallback() {
      const input = this.querySelector("input");
      if (!input || input.hidden) return;
      const field = document.createElement("wt-master-key-input");
      field.required = true;
      field.copy = masterKeyFieldWords(this.lang);
      field.readPack = loadRecoveryPackReader;
      field.maxPdfBytes = MAX_PACK_PDF;
      field.error =
        this.querySelector("p:not(.hint)")?.textContent ??
        (input.ariaInvalid ? EMPTY_REQUIRED : "");
      const hint = this.querySelector(".hint");
      if (hint) field.append(hint);
      if (input.value) field.fill(input.value);
      field.addEventListener("wt-change", (event) => {
        input.value = (event as CustomEvent<MasterKeyChangeDetail>).detail.masterKey ?? "";
        field.error = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      input.form!.addEventListener("submit", (event) => {
        if (event.submitter?.hasAttribute("formnovalidate") || input.value) return;
        event.preventDefault();
        field.attempted = true;
        field.error = EMPTY_REQUIRED;
      });
      input.hidden = true;
      this.replaceChildren(input, field);
    }
  },
);
