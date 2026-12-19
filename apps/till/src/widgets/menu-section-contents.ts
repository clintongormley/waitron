import { shownMembers, type DocumentMember } from "@waitron/shared";
import { menuGrid } from "@waitron/ui";
import { jumpToMenuHeading, scrollSource } from "@waitron/ui/src/menu-jump.js";
import { html, nothing, type TemplateResult } from "lit";

type Section = Extract<DocumentMember, { kind: "section" }>;

export function sectionContents(
  browser: HTMLElement,
  members: readonly DocumentMember[],
  includeSets: boolean,
  sections: ReadonlyMap<string, unknown>,
  name: (section: Section) => string,
  tile: (member: DocumentMember) => TemplateResult | typeof nothing,
) {
  const links: TemplateResult[] = [];
  const content: TemplateResult[] = [];
  const jump = (id: string) => {
    const source = scrollSource(browser);
    const root = browser.shadowRoot!;
    const head = root.querySelector("[data-menu-head]")!;
    jumpToMenuHeading(
      root.getElementById(id)!,
      source instanceof Document ? source.scrollingElement : source,
      getComputedStyle(head).position === "sticky" ? head.getBoundingClientRect().height : 0,
    );
  };
  let tiles: TemplateResult[] = [];
  function flush() {
    if (tiles.length) content.push(menuGrid(tiles));
    tiles = [];
  }
  function visit(list: readonly DocumentMember[]) {
    for (const member of shownMembers(list, includeSets)) {
      if (member.kind !== "section" || !sections.has(member.sectionId)) {
        const cell = tile(member);
        if (cell !== nothing) tiles.push(cell);
        continue;
      }
      flush();
      // Direct includes can repeat a section, so each occurrence needs its own target.
      const id = `menu-section-${links.length}`;
      const label = name(member);
      links.push(
        html`<button
          type="button"
          class="toggle-pill"
          data-section-jump
          aria-controls=${id}
          @click=${() => jump(id)}
        >
          ${label}
        </button>`,
      );
      content.push(html`<h3 id=${id} tabindex="-1">${label}</h3>`);
      visit(member.members);
      flush();
    }
  }
  visit(members);
  flush();
  return html`<section data-region="section">
    ${links.length ? html`<div class="section-jumps toggle-pills">${links}</div>` : nothing}
    ${content}
  </section>`;
}
