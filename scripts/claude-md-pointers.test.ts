import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * CLAUDE.md and its .claude/rules/ files hold the rules and point at topic files under docs/developers/ for the receipts; a
 * renamed or deleted file leaves a reader directed at nothing. Checks markdown links and backticked
 * paths, and each rule file's `paths:` globs, since a glob that matches nothing never loads its rules.
 * CLAUDE.md's SIZE is deliberately not gated.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CLAUDE_MD = join(ROOT, "CLAUDE.md");
/** Area rules Claude Code loads by path. */
const RULES_DIR = ".claude/rules";

const TOPIC_FILES = [
  "docs/developers/ci-and-gates.md",
  "docs/developers/conventions-ui.md",
  "docs/developers/conventions-data.md",
  "docs/developers/testing-guide.md",
  "docs/developers/workflow-guide.md",
  "docs/developers/design-system.md",
  "docs/developers/writing-claims.md",
];

/**
 * Only paths rooted at a real top-level directory are checked. A backtick also holds commands,
 * globs, runtime artefacts a test writes (`coverage/.tmp/…`) and relative shapes describing a
 * family of files (`src/index.ts`, meaning "every package's"), none of which name a file in this
 * tree.
 */
const REPO_ROOTS = [
  "apps/",
  "packages/",
  "docs/",
  "scripts/",
  "deploy/",
  "bench/",
  ".github/",
  ".husky/",
];
const PATH_LIKE =
  /^[A-Za-z0-9_.][A-Za-z0-9_./-]*\.(?:ts|tsx|md|mjs|js|json|sql|yml|yaml|css|sh|conf|example)$/;

function markdownLinkTargets(markdown: string): string[] {
  const targets = new Set<string>();
  for (const [, target] of markdown.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    targets.add(target.split("#")[0]!);
  }
  return [...targets];
}

function backtickedPaths(markdown: string): string[] {
  const targets = new Set<string>();
  for (const [, token] of markdown.matchAll(/`([^`\n]+)`/g)) {
    const t = token.trim();
    if (!REPO_ROOTS.some((r) => t.startsWith(r))) continue;
    if (/[*?[\]\s]/.test(t)) continue;
    if (!PATH_LIKE.test(t)) continue;
    targets.add(t);
  }
  return [...targets];
}

/** CLAUDE.md, its area rule files, and every topic file it defers to, design-system.md included. */
function governedFiles(): { name: string; markdown: string }[] {
  const rules = readdirSync(join(ROOT, RULES_DIR))
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => `${RULES_DIR}/${f}`);
  return ["CLAUDE.md", ...rules, ...TOPIC_FILES].map((f) => ({
    name: f,
    markdown: readFileSync(join(ROOT, f), "utf8"),
  }));
}

/** The globs a rule file's `paths:` front matter lists. */
function rulePaths(markdown: string): string[] {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(markdown)?.[1] ?? "";
  const list = /^paths:\n((?:[ \t]+-.*\n?)*)/m.exec(front)?.[1] ?? "";
  return [...list.matchAll(/^[ \t]+-[ \t]+["']?([^"'\n]+?)["']?[ \t]*$/gm)].map(
    ([, glob]) => glob!,
  );
}

/** The part of a glob before its first wildcard, cut back to the last `/`: a folder that must exist. */
function fixedPrefix(glob: string): string {
  const wildcard = glob.search(/[*?{[]/);
  const fixed = wildcard === -1 ? glob : glob.slice(0, wildcard);
  return fixed.slice(0, fixed.lastIndexOf("/") + 1);
}

/** Tracked and untracked-but-not-ignored files, so a rule file's new target counts before its commit. */
function repositoryFiles(): string[] {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: ROOT,
    env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\n")
    .filter(Boolean);
}

/** A glob whose folder is gone, or that no file matches, loads its rule file for nothing. */
function deadGlobs(globs: string[], files: string[]): string[] {
  return globs.filter((glob) => {
    const prefix = fixedPrefix(glob);
    if (prefix !== "" && !existsSync(join(ROOT, prefix))) return true;
    return !files.some((file) => file.startsWith(prefix) && matchesGlob(file, glob));
  });
}

/** Workspace package folders that no glob covers; a package stands for its `src/index.ts`. */
function uncoveredPackages(packageDirs: string[], globs: string[]): string[] {
  return packageDirs.filter(
    (dir) => !globs.some((glob) => matchesGlob(`${dir}/src/index.ts`, glob)),
  );
}

function workspacePackageDirs(): string[] {
  return ["apps", "packages"].flatMap((parent) =>
    readdirSync(join(ROOT, parent))
      .filter((name) => existsSync(join(ROOT, parent, name, "package.json")))
      .map((name) => `${parent}/${name}`),
  );
}

describe("the extractors themselves", () => {
  // Without these, a broken regex returns [] and every check below passes having examined nothing.
  it("finds the markdown links and backticked paths that are really there", () => {
    const markdown = readFileSync(CLAUDE_MD, "utf8");
    expect(markdownLinkTargets(markdown)).toContain("docs/developers/conventions-data.md");
    expect(backtickedPaths(markdown)).toContain("scripts/claude-md-pointers.test.ts");
    const dataRules = readFileSync(join(ROOT, ".claude/rules/data.md"), "utf8");
    expect(backtickedPaths(dataRules)).toContain("scripts/journal-monotonic.test.ts");
  });

  it("rejects a planted pointer to a file that does not exist (positive control)", () => {
    const planted = "See [nope](docs/developers/not-a-file.md) and `scripts/not-a-guard.test.ts`.";
    const found = [...markdownLinkTargets(planted), ...backtickedPaths(planted)];
    expect(found).toEqual(
      expect.arrayContaining(["docs/developers/not-a-file.md", "scripts/not-a-guard.test.ts"]),
    );
    expect(found.filter((f) => !existsSync(join(ROOT, f)))).toHaveLength(2);
  });

  it("ignores backticks that are not repository paths", () => {
    const noise =
      "`pnpm --filter x test` `coverage/.tmp/coverage-41.json` `src/index.ts` `scripts/**/*.ts`";
    expect(backtickedPaths(noise)).toEqual([]);
  });
});

describe("CLAUDE.md pointers", () => {
  it("points only at files that exist, in CLAUDE.md and every topic file", () => {
    const missing: string[] = [];
    for (const { name, markdown } of governedFiles()) {
      // A markdown link resolves relative to the file's OWN directory, the way a reader following
      // it on GitHub resolves it; a repo-root fallback would pass a link that 404s.
      const dir = join(ROOT, name, "..");
      for (const target of markdownLinkTargets(markdown)) {
        if (!existsSync(join(dir, target))) missing.push(`${name} -> ${target} (link)`);
      }
      // A backticked path is a citation, root-relative by this repository's convention.
      for (const target of backtickedPaths(markdown)) {
        if (!existsSync(join(ROOT, target))) missing.push(`${name} -> ${target} (path)`);
      }
    }
    expect(missing, `pointers to files that do not exist:\n${missing.join("\n")}`).toEqual([]);
  });

  it("checks every area rule file, and CLAUDE.md names each one", () => {
    const rules = governedFiles()
      .map((f) => f.name)
      .filter((name) => name.startsWith(`${RULES_DIR}/`));
    expect(rules.length).toBeGreaterThan(0);
    const markdown = readFileSync(CLAUDE_MD, "utf8");
    for (const name of rules) {
      const file = name.slice(RULES_DIR.length + 1);
      expect(markdown, `CLAUDE.md does not name ${file}`).toContain(`\`${file}\``);
    }
  });

  it("names a topic file for each area it defers detail to", () => {
    const markdown = readFileSync(CLAUDE_MD, "utf8");
    for (const file of TOPIC_FILES) {
      expect(markdown, `CLAUDE.md no longer points at ${file}`).toContain(file);
      expect(existsSync(join(ROOT, file)), `${file} is missing`).toBe(true);
    }
  });
});

describe("area rule files' paths", () => {
  const rules = governedFiles().filter((f) => f.name.startsWith(`${RULES_DIR}/`));

  it("reads a planted paths list, prefix and package the way the checks below rely on", () => {
    const planted = '---\npaths:\n  - "apps/server/src/guide/**"\n  - "**/*.test.ts"\n---\n\n# x\n';
    expect(rulePaths(planted)).toEqual(["apps/server/src/guide/**", "**/*.test.ts"]);
    expect(fixedPrefix("apps/server/src/recovery-surface*.ts")).toBe("apps/server/src/");
    expect(fixedPrefix("deploy/waitron.sh")).toBe("deploy/");
    expect(fixedPrefix("**/test/**")).toBe("");
    const files = ["apps/server/src/carry-on.ts", "deploy/waitron.sh"];
    expect(
      deadGlobs(["apps/no-such-app/**", "apps/server/src/gone.ts", "apps/server/src/*.ts"], files),
    ).toEqual(["apps/no-such-app/**", "apps/server/src/gone.ts"]);
    expect(uncoveredPackages(["apps/server", "packages/new"], ["apps/server/**"])).toEqual([
      "packages/new",
    ]);
  });

  it("gives every rule file a non-empty paths list", () => {
    expect(rules.length).toBeGreaterThan(0);
    const empty = rules.filter(({ markdown }) => rulePaths(markdown).length === 0);
    expect(empty.map((f) => f.name)).toEqual([]);
  });

  it("names only folders that exist and globs that match a file", () => {
    const files = repositoryFiles();
    const dead = rules.flatMap(({ name, markdown }) =>
      deadGlobs(rulePaths(markdown), files).map((glob) => `${name}: ${glob}`),
    );
    expect(dead, `globs whose folder is gone or that match no file:\n${dead.join("\n")}`).toEqual(
      [],
    );
  });

  it("covers every workspace app and package with at least one rule file", () => {
    const globs = rules.flatMap(({ markdown }) => rulePaths(markdown));
    const packages = workspacePackageDirs();
    expect(packages).toContain("apps/server");
    const uncovered = uncoveredPackages(packages, globs);
    expect(uncovered, `no rule file's paths cover:\n${uncovered.join("\n")}`).toEqual([]);
  });
});
