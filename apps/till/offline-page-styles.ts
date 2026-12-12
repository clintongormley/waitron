import { readFileSync } from "node:fs";
import { readDefaults } from "../../packages/ui-core/src/theme/defaults.js";
import { ownSize } from "../../packages/ui-core/src/theme/text.js";

export function offlinePageStyles(): string {
  const defaults = readDefaults(
    readFileSync(new URL("../../packages/ui-core/src/tokens/colors.css", import.meta.url), "utf8"),
    readFileSync(
      new URL("../../packages/ui-core/src/tokens/structure.css", import.meta.url),
      "utf8",
    ),
  );
  const palette = [
    "--wt-color-bg",
    "--wt-color-surface",
    "--wt-color-border",
    "--wt-color-text",
    "--wt-color-primary-text",
    "--wt-color-focus",
  ];
  const layout = [
    "--wt-space-2",
    "--wt-space-4",
    "--wt-space-5",
    "--wt-space-6",
    "--wt-radius-md",
    "--wt-radius-lg",
    "--wt-font-family",
    "--wt-state-outline",
    "--wt-focus-ring",
    "--wt-focus-offset",
  ];
  const colors = palette.map(
    (name) => `${name}: light-dark(${defaults.light[name]}, ${defaults.dark[name]});`,
  );
  const sizes = layout.map((name) => `${name}: ${defaults.structure[name]};`);
  // Keep the responsive card in step with the server shell. The worker must serve it offline.
  return `:root {
color-scheme: light dark;
${colors.join("\n")}
${sizes.join("\n")}
--wt-font-size-md: ${ownSize("md", defaults)}px;
--wt-font-size-xl: ${ownSize("xl", defaults)}px;
}
body {
margin: 0;
padding: var(--wt-space-5) var(--wt-space-4);
background: var(--wt-color-bg);
color: var(--wt-color-text);
font-family: var(--wt-font-family);
font-size: var(--wt-font-size-md);
line-height: 1.5;
}
main {
box-sizing: border-box;
max-inline-size: 720px;
margin-inline: auto;
padding: var(--wt-space-5) var(--wt-space-6) var(--wt-space-6);
background: var(--wt-color-surface);
border: 1px solid var(--wt-color-border);
border-radius: var(--wt-radius-lg);
}
.box-page-header {
margin-block-end: var(--wt-space-2);
padding-block-end: var(--wt-space-4);
border-block-end: 1px solid var(--wt-color-border);
}
.box-page-header svg { display: block; inline-size: 224px; max-inline-size: 100%; block-size: auto; }
h1 { font-size: var(--wt-font-size-xl); margin: var(--wt-space-2) 0 var(--wt-space-4); }
p { overflow-wrap: anywhere; }
a { color: var(--wt-color-primary-text); overflow-wrap: anywhere; }
a:focus-visible { outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset); }
@media (max-width: 480px) {
body { padding: var(--wt-space-2); }
main { padding: var(--wt-space-4); border-radius: var(--wt-radius-md); }
}`;
}
