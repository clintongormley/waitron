import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PACKAGES_WITHOUT_TESTS, classify } from "./changed-scope.mjs";
import {
  formatScope,
  scopeForPaths,
  scriptRunCheck,
  workspacePackages,
} from "./changed-packages.mjs";

const ROOT = "/repo";

/** One `pnpm ls -r --depth -1 --json` entry for a workspace member. */
const member = (name, dir) => ({ name, version: "0.0.0", path: `${ROOT}/${dir}`, private: true });

/**
 * A `pnpm ls -r --depth -1 --json` result. The workspace ROOT is always the first entry — that is
 * what the real command emits.
 */
const ls = (...members) =>
  JSON.stringify([{ name: "waitron", path: ROOT, private: true }, ...members]);

const WORKSPACE = workspacePackages(
  ls(
    member("@waitron/db", "packages/db"),
    member("@waitron/payments", "packages/payments"),
    member("@waitron/server", "apps/server"),
    member("@waitron/bench-pglite", "bench/pglite-throughput"),
  ),
  ROOT,
);

describe("workspacePackages", () => {
  it("excludes the workspace root, whose path IS the repository root", () => {
    expect(workspacePackages(ls(member("@waitron/db", "packages/db")), ROOT)).toEqual([
      { name: "@waitron/db", dir: "packages/db" },
    ]);
  });

  // Every path this is compared against comes from `git diff --name-only`, which is `/`-delimited on
  // every platform, so `dir` must be too — `path.relative` returns the platform's own separator.
  // This passes trivially on darwin and in CI (`sep` is `/` there); it exists so that a separator
  // where it is not cannot silently turn scoping off by attributing nothing and going global.
  it("reports directories with forward slashes, whatever the platform separator is", () => {
    const nested = workspacePackages(ls(member("@waitron/bench", "bench/pglite-throughput")), ROOT);

    expect(nested).toEqual([{ name: "@waitron/bench", dir: "bench/pglite-throughput" }]);
    expect(nested[0].dir).not.toContain("\\");
  });

  it("reports each member's directory relative to the repository root", () => {
    expect(WORKSPACE).toEqual([
      { name: "@waitron/db", dir: "packages/db" },
      { name: "@waitron/payments", dir: "packages/payments" },
      { name: "@waitron/server", dir: "apps/server" },
      { name: "@waitron/bench-pglite", dir: "bench/pglite-throughput" },
    ]);
  });

  // Every caller treats null as "we could not read the workspace", which is a reason to run
  // everything. The empty ARRAY would be the definite answer "this workspace has no members".
  it("returns null when pnpm emitted nothing at all", () => {
    expect(workspacePackages("", ROOT)).toBeNull();
    expect(workspacePackages("   ", ROOT)).toBeNull();
  });

  it("returns null for output that is not JSON", () => {
    expect(workspacePackages("ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND", ROOT)).toBeNull();
  });

  // `pnpm ls --json` reports its OWN failures as valid JSON on stdout. It parses, so only the shape
  // check tells it apart from a real result.
  it("returns null for pnpm's own error object, which is valid JSON", () => {
    expect(
      workspacePackages('{"error":{"code":"pnpm","message":"Unsupported package selector"}}', ROOT),
    ).toBeNull();
  });

  it("returns null for an entry missing a name or a path", () => {
    expect(workspacePackages(JSON.stringify([{ path: `${ROOT}/packages/db` }]), ROOT)).toBeNull();
    expect(workspacePackages(JSON.stringify([{ name: "@waitron/db" }]), ROOT)).toBeNull();
  });

  // A member outside the checkout cannot own any path in the diff, and the relative path to it
  // would escape upwards ("../elsewhere"). Rather than silently dropping it — which would attribute
  // its files to nothing and quietly widen every run to global — the whole read fails closed.
  it("returns null for a member that is not inside the repository root", () => {
    expect(
      workspacePackages(JSON.stringify([{ name: "@waitron/x", path: "/elsewhere" }]), ROOT),
    ).toBeNull();
  });

  it("tolerates a repository root given with a trailing slash", () => {
    expect(workspacePackages(ls(member("@waitron/db", "packages/db")), `${ROOT}/`)).toEqual([
      { name: "@waitron/db", dir: "packages/db" },
    ]);
  });
});

/** `scopeForPaths`'s workspace argument, as a thunk that records whether it was called. */
const loader = (packages) => {
  const load = () => {
    load.called = true;
    return packages;
  };
  load.called = false;
  return load;
};

const workspace = (packages = WORKSPACE) => loader(packages);

describe("scopeForPaths", () => {
  it("attributes a source file to the package that owns it", () => {
    expect(scopeForPaths(["packages/db/src/index.ts"], workspace())).toMatchObject({
      kind: "packages",
      packages: ["@waitron/db"],
    });
  });

  it("attributes a file at a package's own root, not only under src/", () => {
    expect(scopeForPaths(["packages/db/package.json"], workspace()).packages).toEqual([
      "@waitron/db",
    ]);
  });

  it("deduplicates and sorts the packages it attributes", () => {
    expect(
      scopeForPaths(
        [
          "packages/payments/src/reconcile.ts",
          "packages/db/src/index.ts",
          "packages/db/src/schema.ts",
        ],
        workspace(),
      ).packages,
    ).toEqual(["@waitron/db", "@waitron/payments"]);
  });

  it("ignores blank lines, which a git diff pipe can produce", () => {
    expect(scopeForPaths(["packages/db/src/index.ts", "", "  "], workspace())).toMatchObject({
      kind: "packages",
      packages: ["@waitron/db"],
    });
  });

  it.each([
    "pnpm-workspace.yaml",
    "pnpm-lock.yaml",
    "tsconfig.base.json",
    "eslint.config.js",
    "vitest.config.ts",
    "package.json",
    ".prettierrc.json",
    ".prettierignore",
  ])("reports a global run for %s, which belongs to no package", (path) => {
    expect(scopeForPaths([path], workspace()).kind).toBe("global");
  });

  it.each([
    ".github/workflows/ci.yml",
    "scripts/changed-scope.mjs",
    ".husky/pre-push",
    "scripts/changed-packages.mjs",
  ])("reports a root run for %s", (path) => {
    expect(scopeForPaths([path], workspace())).toMatchObject({
      kind: "root",
      packages: [],
      root: true,
    });
  });

  it("keeps narrowing to packages when a root path changed too", () => {
    expect(
      scopeForPaths(["scripts/changed-scope.mjs", "packages/db/src/y.ts"], workspace()),
    ).toMatchObject({ kind: "packages", packages: ["@waitron/db"], root: true });
  });

  // Global wins over root — it already runs the repo-level project — but `root` still reports what
  // changed.
  it("reports a global run, still flagged root, when a root path changed beside global config", () => {
    expect(
      scopeForPaths(["scripts/changed-scope.mjs", "pnpm-lock.yaml"], workspace()),
    ).toMatchObject({ kind: "global", packages: [], root: true });
  });

  // ROOT-ONLY, exactly as the inert-config rule is. A package's own `scripts/` belongs to that
  // package, and its suite is what covers it.
  it("attributes a package's own scripts/ directory to the package, not to root scope", () => {
    expect(scopeForPaths(["packages/db/scripts/x.ts"], workspace())).toMatchObject({
      kind: "packages",
      packages: ["@waitron/db"],
      root: false,
    });
  });

  it("selects both installed package consumers when their shared checker changes", () => {
    const packages = workspacePackages(
      ls(
        member("@waitron/ui-core", "packages/ui-core"),
        member("@waitron/contract", "packages/contract"),
      ),
      ROOT,
    );
    expect(
      scopeForPaths(["packages/ui-core/test/package-consumer.test.mjs"], workspace(packages)),
    ).toMatchObject({
      kind: "packages",
      packages: ["@waitron/contract", "@waitron/ui-core"],
      root: false,
    });
  });

  it("runs everything when the shared installed check's reader is missing", () => {
    const packages = workspacePackages(ls(member("@waitron/ui-core", "packages/ui-core")), ROOT);
    expect(
      scopeForPaths(["packages/ui-core/test/package-consumer.test.mjs"], workspace(packages)),
    ).toMatchObject({ kind: "global", packages: [], root: false });
  });

  describe("a root file a workspace member depends on", () => {
    const consumers = workspacePackages(
      ls(
        member("@waitron/server", "apps/server"),
        member("@waitron/print-agent-app", "apps/print-agent"),
        member("@waitron/identity", "packages/identity"),
        member("@waitron/fiscal-verifactu", "packages/fiscal-verifactu"),
        member("@waitron/provisioning", "packages/provisioning"),
        member("@waitron/dashboard", "apps/dashboard"),
        member("@waitron/setup", "apps/setup"),
        member("@waitron/till", "apps/till"),
        member("@waitron/db", "packages/db"),
        member("@waitron/venue-service", "packages/venue-service"),
      ),
      ROOT,
    );

    it("selects the members whose build runs scripts/bundle-node.mjs", () => {
      expect(scopeForPaths(["scripts/bundle-node.mjs"], workspace(consumers))).toMatchObject({
        kind: "packages",
        packages: [
          "@waitron/fiscal-verifactu",
          "@waitron/identity",
          "@waitron/print-agent-app",
          "@waitron/provisioning",
          "@waitron/server",
        ],
        root: true,
      });
    });

    it("selects the three front-ends whose vite.config.ts imports scripts/dev-server-proxy.ts", () => {
      expect(scopeForPaths(["scripts/dev-server-proxy.ts"], workspace(consumers))).toMatchObject({
        kind: "packages",
        packages: ["@waitron/dashboard", "@waitron/setup", "@waitron/till"],
        root: true,
      });
    });

    it.each(["scripts/setup-litestream.mjs", "scripts/setup-s3-test-server.mjs"])(
      "selects the server, whose CI test job runs %s",
      (path) => {
        expect(scopeForPaths([path], workspace(consumers))).toMatchObject({
          kind: "packages",
          packages: ["@waitron/server"],
          root: true,
        });
      },
    );

    it("selects all three packages whose Vitest configs load scripts/vitest-duration-sequencer.mjs", () => {
      expect(
        scopeForPaths(["scripts/vitest-duration-sequencer.mjs"], workspace(consumers)),
      ).toMatchObject({
        kind: "packages",
        packages: ["@waitron/dashboard", "@waitron/server", "@waitron/till"],
        root: true,
      });
    });

    it("selects every member whose coverage merge downloads reports with the root helper", () => {
      expect(
        scopeForPaths(["scripts/download-coverage-blobs.mjs"], workspace(consumers)),
      ).toMatchObject({
        kind: "packages",
        packages: [
          "@waitron/dashboard",
          "@waitron/db",
          "@waitron/fiscal-verifactu",
          "@waitron/provisioning",
          "@waitron/server",
          "@waitron/till",
          "@waitron/venue-service",
        ],
        root: true,
      });
    });

    it("selects the browser packages whose test:merge loads scripts/vitest-shard-coverage-merge.mjs", () => {
      expect(
        scopeForPaths(["scripts/vitest-shard-coverage-merge.mjs"], workspace(consumers)),
      ).toMatchObject({
        kind: "packages",
        packages: [
          "@waitron/dashboard",
          "@waitron/fiscal-verifactu",
          "@waitron/till",
          "@waitron/venue-service",
        ],
        root: true,
      });
    });

    // Every member's CI test command loads it as a Vitest reporter, so a change to it runs
    // everything rather than a hand-kept list of members.
    it("runs everything when scripts/vitest-file-progress.mjs changes, alone or beside a package", () => {
      for (const paths of [
        ["scripts/vitest-file-progress.mjs"],
        ["scripts/vitest-file-progress.mjs", "packages/db/src/y.ts"],
        ["packages/db/src/y.ts", "scripts/vitest-file-progress.mjs", "scripts/bundle-node.mjs"],
      ]) {
        const scope = scopeForPaths(paths, workspace(consumers));
        expect(scope, paths.join(" ")).toEqual({
          kind: "global",
          packages: [],
          root: true,
          deploy: paths.includes("scripts/bundle-node.mjs"),
          reason:
            "scripts/vitest-file-progress.mjs is loaded by every package's tests — running everything",
        });
      }
    });

    it("still gives any other scripts/ file root scope alone", () => {
      const load = loader(consumers);
      expect(scopeForPaths(["scripts/changed-scope.mjs"], load)).toMatchObject({
        kind: "root",
        packages: [],
      });
      expect(load.called).toBe(false);
    });

    it("adds the consumers to the packages a push already names", () => {
      expect(
        scopeForPaths(["scripts/bundle-node.mjs", "packages/db/src/y.ts"], workspace(consumers)),
      ).toMatchObject({
        kind: "packages",
        packages: [
          "@waitron/db",
          "@waitron/fiscal-verifactu",
          "@waitron/identity",
          "@waitron/print-agent-app",
          "@waitron/provisioning",
          "@waitron/server",
        ],
      });
    });

    // A consumer the workspace no longer lists could be a moved member whose build still runs the
    // file under another directory; narrowing without it is the silent direction.
    it("runs everything when a listed consumer is not a workspace member", () => {
      expect(scopeForPaths(["scripts/bundle-node.mjs"], workspace())).toMatchObject({
        kind: "global",
        packages: [],
        root: true,
      });
    });

    it("runs everything when the workspace could not be read", () => {
      expect(scopeForPaths(["scripts/dev-server-proxy.ts"], loader(null))).toMatchObject({
        kind: "global",
      });
    });
  });

  it("reports a root run when the rest of the push is documentation", () => {
    expect(scopeForPaths(["docs/backlog.md", ".husky/pre-push"], workspace())).toMatchObject({
      kind: "root",
      root: true,
    });
  });

  // `kind` and the package list are not two answers to be combined by the caller — the list is
  // empty precisely so a caller that reads it without checking `kind` narrows to nothing rather
  // than to a plausible-looking subset.
  it("empties the package list when the run is global", () => {
    expect(scopeForPaths(["packages/db/src/index.ts", "tsconfig.base.json"], workspace())).toEqual({
      kind: "global",
      packages: [],
      root: false,
      deploy: false,
      reason: expect.stringContaining("tsconfig.base.json"),
    });
  });

  it("does not let a documentation path widen the run", () => {
    expect(
      scopeForPaths(["docs/backlog.md", "CLAUDE.md", "packages/db/src/index.ts"], workspace()),
    ).toMatchObject({ kind: "packages", packages: ["@waitron/db"] });
  });

  it.each([".codex/config.toml", ".impeccable/design.json"])(
    "does not let the inert root config %s widen the run",
    (path) => {
      expect(scopeForPaths([path], workspace())).toMatchObject({
        kind: "documentation",
        packages: [],
      });
    },
  );

  it("gives a documentation-only push its own outcome, distinct from an undetermined one", () => {
    const docs = scopeForPaths(["docs/backlog.md", "CLAUDE.md"], workspace());
    const undetermined = scopeForPaths([], workspace());

    expect(docs.kind).toBe("documentation");
    expect(undetermined.kind).toBe("global");
    expect(docs).not.toEqual(undetermined);
  });

  it("says the paths were documentation, not that they could not be determined", () => {
    expect(scopeForPaths(["docs/backlog.md", "CLAUDE.md"], workspace()).reason).toBe(
      "all 2 changed path(s) are documentation",
    );
    expect(scopeForPaths([], workspace()).reason).toBe(
      "no changed paths could be determined — running everything",
    );
  });

  // Resolving the workspace means running `pnpm ls -r --depth -1 --json`. A thunk, not a value, is
  // what lets this be asserted rather than reasoned about.
  it("does not read the workspace at all for a documentation-only push", () => {
    const load = workspace();
    expect(scopeForPaths(["docs/backlog.md", "CLAUDE.md"], load).kind).toBe("documentation");
    expect(load.called).toBe(false);
  });

  it("does not read the workspace when no changed path could be determined either", () => {
    const load = workspace();
    expect(scopeForPaths([""], load).kind).toBe("global");
    expect(load.called).toBe(false);
  });

  it("does not read the workspace at all for a root-only push", () => {
    const load = loader(WORKSPACE);
    expect(scopeForPaths([".husky/pre-push"], load).kind).toBe("root");
    expect(load.called).toBe(false);
  });

  it("reads the workspace when there is a code path to attribute", () => {
    const load = workspace();
    scopeForPaths(["packages/db/src/index.ts"], load);
    expect(load.called).toBe(true);
  });

  // Same predicate as the docs gate, so the hook cannot classify a push as "has code work" and then
  // find no code path to attribute. isInertPath is imported from scripts/changed-scope.mjs
  // rather than reimplemented, which is what makes this hold by construction.
  it("treats exactly the paths classify() calls documentation as documentation", () => {
    const docsOnly = ["docs/superpowers/specs/x.md", "README.md"];
    expect(classify(docsOnly).code).toBe(false);
    expect(scopeForPaths(docsOnly, workspace()).kind).toBe("documentation");

    const code = [...docsOnly, "packages/provisioning/README.md"];
    expect(classify(code).code).toBe(true);
    expect(scopeForPaths(code, workspace()).kind).toBe("global");
  });

  // Fails CLOSED: an empty list means we could not work out what is being pushed, not that nothing
  // is.
  it("fails closed when no changed path could be determined", () => {
    expect(scopeForPaths([], workspace())).toMatchObject({ kind: "global", packages: [] });
    expect(scopeForPaths([""], workspace())).toMatchObject({
      kind: "global",
      packages: [],
      reason: expect.stringMatching(/running everything/i),
    });
  });

  it("fails closed when the workspace could not be read", () => {
    expect(scopeForPaths(["packages/db/src/index.ts"], workspace(null))).toMatchObject({
      kind: "global",
      packages: [],
    });
  });

  // The sibling directory must NOT be a workspace member for this to test anything: with both
  // listed, a bare `startsWith("packages/db")` matches both members, and the innermost-wins rule
  // then picks the longer one, so the right answer comes out for the wrong reason.
  it("does not attribute a path whose directory merely shares a prefix with a package", () => {
    const dbOnly = workspacePackages(ls(member("@waitron/db", "packages/db")), ROOT);
    expect(scopeForPaths(["packages/db-extra/src/a.ts"], workspace(dbOnly))).toMatchObject({
      kind: "global",
      packages: [],
    });
  });

  it("attributes the sibling once it IS a workspace member", () => {
    const both = workspacePackages(
      ls(member("@waitron/db", "packages/db"), member("@waitron/db-extra", "packages/db-extra")),
      ROOT,
    );
    expect(scopeForPaths(["packages/db-extra/src/a.ts"], workspace(both)).packages).toEqual([
      "@waitron/db-extra",
    ]);
  });

  // No workspace member contains another today, but pnpm-workspace.yaml is one line from making it
  // so, and the failure would be silent: the outer package's suite runs, the inner one's does not.
  it("attributes a nested package to the innermost directory that contains it", () => {
    const nested = workspacePackages(
      ls(member("@waitron/outer", "bench"), member("@waitron/inner", "bench/pglite-throughput")),
      ROOT,
    );
    expect(scopeForPaths(["bench/pglite-throughput/src/x.ts"], workspace(nested)).packages).toEqual(
      ["@waitron/inner"],
    );
    expect(scopeForPaths(["bench/other.ts"], workspace(nested)).packages).toEqual([
      "@waitron/outer",
    ]);
  });

  it("names the path that forced a global run", () => {
    expect(scopeForPaths(["pnpm-lock.yaml"], workspace()).reason).toContain("pnpm-lock.yaml");
  });

  it("names the packages it attributed", () => {
    expect(scopeForPaths(["packages/db/src/index.ts"], workspace()).reason).toContain(
      "@waitron/db",
    );
  });

  it("flags a change to the box image's inputs, independently of the scope kind", () => {
    expect(scopeForPaths(["deploy/Dockerfile"], workspace())).toMatchObject({
      kind: "global",
      deploy: true,
    });
  });

  // Root scope answers `code=false`, so ci.yml's `image` job runs on `deploy` alone for this file.
  it("flags the stand-in BlueZ, which only image-smoke runs, as root scope with deploy=true", () => {
    expect(formatScope(scopeForPaths(["scripts/fake-bluez.py"], workspace()))).toBe(
      "code=false\nscope=root\npackages=\nroot=true\ndeploy=true",
    );
  });

  it("builds the image and tests the server for a release-source generator change", () => {
    expect(formatScope(scopeForPaths(["scripts/generate-hour-release.mjs"], workspace()))).toBe(
      "code=true\nscope=packages\npackages=@waitron/server\nroot=true\ndeploy=true",
    );
  });

  it("does not flag deploy for an ordinary package change", () => {
    expect(scopeForPaths(["packages/db/src/index.ts"], workspace()).deploy).toBe(false);
  });

  it("does not flag deploy for a documentation-only push", () => {
    expect(scopeForPaths(["docs/backlog.md"], workspace()).deploy).toBe(false);
  });

  // Fails CLOSED, exactly as `code` does for the same input: a diff we could not work out is a
  // reason to run the image smoke, not to skip it.
  it("fails closed to deploy=true when the diff could not be determined", () => {
    expect(scopeForPaths([], workspace()).deploy).toBe(true);
  });
});

describe("formatScope", () => {
  it("emits the docs verdict, the outcome, the package list, the root flag and the deploy flag, in that order", () => {
    expect(formatScope(scopeForPaths(["packages/db/src/index.ts"], workspace()))).toBe(
      "code=true\nscope=packages\npackages=@waitron/db\nroot=false\ndeploy=false",
    );
  });

  it("emits an empty package list for a global run", () => {
    expect(formatScope(scopeForPaths(["pnpm-lock.yaml"], workspace()))).toBe(
      "code=true\nscope=global\npackages=\nroot=false\ndeploy=false",
    );
  });

  it("deploy prose keeps image smoke without widening package selection", () => {
    const readme = "deploy/README.md";
    for (const pr of [false, true]) {
      expect(formatScope(scopeForPaths([readme], workspace(), pr))).toBe(
        "code=false\nscope=documentation\npackages=\nroot=false\ndeploy=true",
      );
    }
    const members = () => [
      ...WORKSPACE,
      { name: "@waitron/bench-sqlite-failover", dir: "bench/sqlite-failover" },
    ];
    for (const dir of ["packages/db", "bench/sqlite-failover"]) {
      const file = dir + "/README.md";
      expect(scopeForPaths([readme, file], members)).toMatchObject({
        kind: "packages",
        packages: [members().find((m) => m.dir === dir).name],
        deploy: true,
      });
    }
    expect(scopeForPaths([readme, ".husky/pre-push"], members).kind).toBe("root");
    for (const file of ["deploy/new.md", "bench/new/README.md"])
      expect(scopeForPaths([readme, file], members).kind, file).toBe("global");
  });

  // The third outcome, which the hook reads to skip lint, typecheck and the tests while still
  // running format:check. It must not be spelled the same as a global run.
  it("emits its own line for a documentation-only push", () => {
    expect(formatScope(scopeForPaths(["docs/backlog.md"], workspace()))).toBe(
      "code=false\nscope=documentation\npackages=\nroot=false\ndeploy=false",
    );
  });

  // `code=false` is what makes a `scope=root` pull request skip every code-gated job in ci.yml —
  it("emits its own line for a root-only push", () => {
    expect(formatScope(scopeForPaths([".husky/pre-push"], workspace()))).toBe(
      "code=false\nscope=root\npackages=\nroot=true\ndeploy=false",
    );
  });

  it("reports root=true on a push that mixes root paths with package paths", () => {
    expect(
      formatScope(
        scopeForPaths(["scripts/changed-scope.mjs", "packages/db/src/y.ts"], workspace()),
      ),
    ).toBe("code=true\nscope=packages\npackages=@waitron/db\nroot=true\ndeploy=false");
  });

  // `code` is ci.yml's gate on every job that builds, typechecks, tests or mutates a PACKAGE. For
  // everything `classify` can answer about it is the same verdict, emitted here rather than
  // computed by the workflow's shell so the two cannot drift. Asserted as an equivalence, in both
  // directions, rather than as two separate expectations that could agree by accident.
  it.each([
    [["docs/backlog.md", "CLAUDE.md"], false],
    [["packages/db/src/index.ts"], true],
    [["tsconfig.base.json"], true],
    [[], true],
  ])("emits code=<classify's verdict> for %s", (paths, expected) => {
    const scope = scopeForPaths(paths, workspace());
    expect(formatScope(scope).split("\n")[0]).toBe(`code=${expected}`);
    expect(classify(paths).code).toBe(expected);
  });

  // The one place the two part company. A root path neither ROOT_SCOPE_CONSUMERS nor
  // GLOBAL_ROOT_FILES lists IS code — `isInertPath` says so, and it can break the repo-level suite —
  // but gives no `code`-gated job in ci.yml anything to do.
  it("emits code=false for a root-only push, where classify says code", () => {
    expect(classify([".husky/pre-push"]).code).toBe(true);
    expect(formatScope(scopeForPaths([".husky/pre-push"], workspace())).split("\n")[0]).toBe(
      "code=false",
    );
  });

  // The hook splits this on whitespace to build one `--filter "...<pkg>"` argument per name, so the
  // separator is part of the contract.
  it("separates several packages with a single space", () => {
    expect(
      formatScope(
        scopeForPaths(["packages/db/src/a.ts", "packages/payments/src/b.ts"], workspace()),
      ),
    ).toBe(
      "code=true\nscope=packages\npackages=@waitron/db @waitron/payments\nroot=false\ndeploy=false",
    );
  });

  // The fifth line, which ci.yml's `changes` job reads into its `deploy` output so the `image` job
  // can scope its smoke to image-input changes on a pull request.
  it("emits deploy=true as its own line when the box image's inputs changed", () => {
    expect(formatScope(scopeForPaths(["deploy/Dockerfile"], workspace()))).toBe(
      "code=true\nscope=global\npackages=\nroot=false\ndeploy=true",
    );
  });
});

// A workspace member's `scripts` block, as the reader hands it back.
const declaring = (...names) => Object.fromEntries(names.map((name) => [name, "vitest run"]));

/** A reader that answers from a `{dir: scripts}` map, and `null` for anything else. */
const scriptsFor = (byDir) => (dir) => byDir[dir] ?? null;

describe("scriptRunCheck", () => {
  const members = [
    { name: "@waitron/db", dir: "packages/db" },
    { name: "@waitron/payments", dir: "packages/payments" },
  ];
  const bothDeclare = scriptsFor({
    "packages/db": declaring("test:coverage"),
    "packages/payments": declaring("test:coverage"),
  });

  it("passes when every selected package declares the script", () => {
    expect(scriptRunCheck(members, "test:coverage", bothDeclare)).toMatchObject({ ok: true });
  });

  it("names the script and the count in its reason", () => {
    const { reason } = scriptRunCheck(members, "test:coverage", bothDeclare);
    expect(reason).toContain("test:coverage");
    expect(reason).toContain("2");
  });

  // `pnpm --filter "waitron" --no-sort test:coverage` selects nothing and exits 0.
  // workspacePackages drops the root by path, so the guard sees an empty selection.
  it("fails when the filter selected no workspace member at all", () => {
    expect(scriptRunCheck([], "test:coverage", bothDeclare)).toMatchObject({ ok: false });
    expect(scriptRunCheck([], "test:coverage", bothDeclare).reason).toMatch(/no workspace member/i);
  });

  // Fails CLOSED, but in the opposite direction from scopeForPaths: there, not knowing means run
  // everything; here, not knowing means we cannot claim anything ran, and a guard that cannot tell
  // must not report success.
  it("fails when the workspace layout could not be read", () => {
    expect(scriptRunCheck(null, "test:coverage", bothDeclare)).toMatchObject({ ok: false });
  });

  // The reader answers `null` for `packages/payments`, which is not the same answer as `{}`:
  // "we could not look" is a reason to refuse, "it declares nothing" is a reason to look at the
  // exemption list.
  it("fails when a selected package's manifest could not be read", () => {
    const check = scriptRunCheck(
      members,
      "test:coverage",
      scriptsFor({ "packages/db": declaring("test:coverage") }),
    );
    expect(check.ok).toBe(false);
    expect(check.reason).toContain("@waitron/payments");
    expect(check.reason).toContain("could not be read");
  });

  // A member that declares no test script is a decision someone has to make deliberately, not
  // something that silently costs a shard its whole run.
  it("fails when a selected package declares no such script and is not exempt", () => {
    const check = scriptRunCheck(
      members,
      "test:coverage",
      scriptsFor({
        "packages/db": declaring("test:coverage"),
        "packages/payments": declaring("typecheck"),
      }),
    );
    expect(check.ok).toBe(false);
    expect(check.reason).toContain("@waitron/payments");
    expect(check.reason).toContain("PACKAGES_WITHOUT_TESTS");
  });

  it("passes when an exempt package declares no such script", () => {
    const withBench = [...members, { name: PACKAGES_WITHOUT_TESTS[0], dir: "bench/x" }];
    const check = scriptRunCheck(
      withBench,
      "test:coverage",
      scriptsFor({
        "packages/db": declaring("test:coverage"),
        "packages/payments": declaring("test:coverage"),
        "bench/x": declaring("bench"),
      }),
    );
    expect(check).toMatchObject({ ok: true });
  });

  // Nothing runs, and that is the honest answer rather than a failure — but it has to be SAID, or
  // the shard reports success with an empty log and no way to tell it apart from a real run.
  it("passes and says so when every selected package is exempt", () => {
    const check = scriptRunCheck(
      [{ name: PACKAGES_WITHOUT_TESTS[0], dir: "bench/x" }],
      "test:coverage",
      scriptsFor({ "bench/x": declaring("bench") }),
    );
    expect(check.ok).toBe(true);
    expect(check.reason).toMatch(/nothing to run/i);
    expect(check.reason).toContain(PACKAGES_WITHOUT_TESTS[0]);
  });
});

// The CLI is only reachable by running the file, so these spawn it. What they add over the unit
// tests above is what no exported function can show: that it resolves the REAL workspace by running
// `pnpm ls -r --depth -1 --json` itself, and that the two streams stay apart — the hook reads
// stdout with `sed -n 's/^scope=//p'` and `sed -n 's/^packages=//p'`, so a stray line there that
// happened to start with either prefix would become a bogus scope.
describe("the CLI", () => {
  const repoRoot = join(import.meta.dirname, "..");
  const script = join(import.meta.dirname, "changed-packages.mjs");

  /** Runs the script with `input` on stdin, from the repository root, keeping its streams apart. */
  const run = (input, ...args) => {
    const result = spawnSync(process.execPath, [script, ...args], {
      input,
      encoding: "utf8",
      cwd: repoRoot,
    });
    expect(result.status).toBe(0);
    return result;
  };

  it("resolves this workspace and attributes a real package directory", () => {
    expect(run("packages/db/src/index.ts\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/db\nroot=false\ndeploy=false\n",
    );
  });

  it("attributes several real package directories", () => {
    expect(run("packages/db/src/index.ts\napps/server/src/boot.ts\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/db @waitron/server\nroot=false\ndeploy=false\n",
    );
  });

  it("reports a global run for root configuration", () => {
    expect(run("tsconfig.base.json\n").stdout).toBe(
      "code=true\nscope=global\npackages=\nroot=false\ndeploy=false\n",
    );
  });

  it("flags deploy=true for a change to the box image's inputs", () => {
    expect(run("deploy/Dockerfile\n").stdout).toBe(
      "code=true\nscope=global\npackages=\nroot=false\ndeploy=true\n",
    );
  });

  it("reports a root run for the repository\u2019s own machinery", () => {
    expect(run(".husky/pre-push\n").stdout).toBe(
      "code=false\nscope=root\npackages=\nroot=true\ndeploy=false\n",
    );
  });

  it("selects the real bundle-node consumers and builds the image when that script changes", () => {
    expect(run("scripts/bundle-node.mjs\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/fiscal-verifactu @waitron/identity @waitron/print-agent-app " +
        "@waitron/provisioning @waitron/server\nroot=true\ndeploy=true\n",
    );
  });

  it("selects the customer menu browser package when its source changes", () => {
    expect(run("apps/customer-menu/src/main.ts\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/customer-menu\nroot=false\ndeploy=false\n",
    );
  });

  it("selects the server, whose CI test job runs scripts/setup-litestream.mjs", () => {
    expect(run("scripts/setup-litestream.mjs\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/server\nroot=true\ndeploy=false\n",
    );
  });

  it("selects the server, whose CI test job runs scripts/setup-s3-test-server.mjs, and the image smoke, which reads its versitygw pin", () => {
    expect(run("scripts/setup-s3-test-server.mjs\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/server\nroot=true\ndeploy=true\n",
    );
  });

  it("selects all three packages whose Vitest configs load scripts/vitest-duration-sequencer.mjs", () => {
    expect(run("scripts/vitest-duration-sequencer.mjs\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/dashboard @waitron/server @waitron/till\nroot=true\ndeploy=false\n",
    );
  });

  it("selects the real coverage download consumers", () => {
    expect(run("scripts/download-coverage-blobs.mjs\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/dashboard @waitron/db @waitron/fiscal-verifactu @waitron/provisioning @waitron/server @waitron/till @waitron/venue-service\n" +
        "root=true\ndeploy=false\n",
    );
  });

  it("selects the real browser packages whose test:merge loads scripts/vitest-shard-coverage-merge.mjs", () => {
    expect(run("scripts/vitest-shard-coverage-merge.mjs\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/dashboard @waitron/fiscal-verifactu @waitron/till @waitron/venue-service\n" +
        "root=true\ndeploy=false\n",
    );
  });

  it("runs everything when scripts/vitest-file-progress.mjs changes", () => {
    expect(run("scripts/vitest-file-progress.mjs\n").stdout).toBe(
      "code=true\nscope=global\npackages=\nroot=true\ndeploy=false\n",
    );
  });

  it("selects the real front-ends that import scripts/dev-server-proxy.ts", () => {
    expect(run("scripts/dev-server-proxy.ts\n").stdout).toBe(
      "code=true\nscope=packages\npackages=@waitron/dashboard @waitron/setup @waitron/till\n" +
        "root=true\ndeploy=false\n",
    );
  });

  it("reports a documentation-only push through the CLI too", () => {
    expect(run("docs/backlog.md\nCLAUDE.md\n").stdout).toBe(
      "code=false\nscope=documentation\npackages=\nroot=false\ndeploy=false\n",
    );
  });

  it("fails closed on empty stdin", () => {
    expect(run("").stdout).toBe("code=true\nscope=global\npackages=\nroot=false\ndeploy=true\n");
    expect(run("\n").stdout).toBe("code=true\nscope=global\npackages=\nroot=false\ndeploy=true\n");
  });

  it("puts the reason on stderr, where the hook's sed cannot reach it", () => {
    const { stdout, stderr } = run("packages/db/src/index.ts\n");
    expect(stderr).toContain("@waitron/db");
    expect(stdout).not.toContain("changed-packages:");
  });
});

// CI uses this guard before test:coverage; the hook uses it before typecheck. It reads a
// `pnpm <the same filters> ls --depth -1 --json` result and answers with an EXIT CODE, which is the
// only part of it the shell can act on — so these spawn it rather than calling scriptRunCheck.
//
// Every input below is a real path in this checkout, because the reader this CLI passes in is
// `readFileSync` on `<dir>/package.json`: pointing it at a fabricated directory would only ever
// exercise the unreadable-manifest branch.
describe("the runnable CLI", () => {
  const repoRoot = join(import.meta.dirname, "..");
  const script = join(import.meta.dirname, "changed-packages.mjs");

  /** One `pnpm ls --depth -1 --json` entry, with an absolute path as pnpm emits. */
  const entry = (name, dir) => ({ name, version: "0.0.0", path: join(repoRoot, dir) });

  const runnable = (entries) =>
    spawnSync(process.execPath, [script, "runnable", "test:coverage"], {
      input: JSON.stringify(entries),
      encoding: "utf8",
      cwd: repoRoot,
    });

  it("exits 0 when a selected package really declares test:coverage", () => {
    const result = runnable([entry("@waitron/db", "packages/db")]);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("test:coverage");
  });

  it("exits 1 for a selection that is the workspace root and nothing else", () => {
    const result = runnable([{ name: "waitron", version: "0.0.0", path: repoRoot }]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/no workspace member/i);
  });

  // `pnpm ls` emits zero bytes on both streams, exit 0, when its filter matches nothing. The guard
  // has to read that as "nothing would run", not as "no packages needed running".
  it("exits 1 on an empty pnpm ls result", () => {
    const empty = spawnSync(process.execPath, [script, "runnable", "test:coverage"], {
      input: "",
      encoding: "utf8",
      cwd: repoRoot,
    });
    expect(empty.status).toBe(1);
  });

  it("exits 0 when the only selected package is the exempt one", () => {
    const result = runnable([entry(PACKAGES_WITHOUT_TESTS[0], "bench/sqlite-failover")]);
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/nothing to run/i);
  });

  // Same real directory, a name that is not on the exemption list — which is what a NEW member with
  // no test:coverage script would look like.
  it("exits 1 for an unexempt package that declares no test:coverage script", () => {
    const result = runnable([entry("@waitron/newcomer", "bench/pglite-throughput")]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("@waitron/newcomer");
  });

  it("exits 1 when a selected package's manifest cannot be read", () => {
    const result = runnable([entry("@waitron/gone", "packages/does-not-exist")]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("@waitron/gone");
  });
});

describe("implicit package test readers", () => {
  const packages = [
    { name: "@waitron/till", dir: "apps/till" },
    { name: "@waitron/server", dir: "apps/server" },
    { name: "@waitron/shared", dir: "packages/shared" },
  ];
  it.each([
    "apps/till/src/api/server-router.ts",
    "apps/till/src/api/client.ts",
    "apps/till/src/i18n/strings.ts",
  ])("selects the server reader when %s changes", (path) => {
    expect(scopeForPaths([path], () => packages)).toMatchObject({
      kind: "packages",
      packages: ["@waitron/server", "@waitron/till"],
    });
  });
  it.each([false, true])("runs globally if the implicit reader is absent (PR mode %s)", (pr) => {
    expect(
      scopeForPaths(
        ["apps/till/src/api/client.ts"],
        () => packages.filter((p) => p.name !== "@waitron/server"),
        pr,
      ).kind,
    ).toBe("global");
  });
  it("keeps an unrelated package independent", () => {
    expect(scopeForPaths(["packages/shared/src/time-zone.ts"], () => packages)).toMatchObject({
      kind: "packages",
      packages: ["@waitron/shared"],
    });
  });
});

describe("brand selection", () => {
  const readers = ["dashboard", "setup", "till", "ui"];
  const packages = readers.map((name) => ({
    name: `@waitron/${name}`,
    dir: name === "ui" ? "packages/ui" : `apps/${name}`,
  }));
  it("keeps all brand readers alongside deploy prose", () => {
    expect(
      scopeForPaths(["packages/ui/brand/README.md", "deploy/README.md"], () => packages),
    ).toMatchObject({
      kind: "brand",
      packages: readers.map((name) => "@waitron/" + name),
      deploy: true,
    });
  });
  it.each(["png/waitron-mark.png", "public/icon.ico", "logo.svg", "README.md"])(
    "narrows %s with or without documentation",
    (file) => {
      for (const docs of [[], ["docs/backlog.md", "README.md"]]) {
        const scope = scopeForPaths([`packages/ui/brand/${file}`, ...docs], () => packages);
        expect(formatScope(scope)).toBe(
          "code=true\nscope=brand\npackages=@waitron/dashboard @waitron/setup @waitron/till @waitron/ui\nroot=false\ndeploy=false",
        );
      }
    },
  );
  it.each([
    "packages/ui/src/index.ts",
    "packages/ui/brand/build-icons.mjs",
    "packages/ui/brand/unknown.txt",
    "packages/ui/brand-extra/icon.png",
  ])("keeps normal selection alongside %s", (path) => {
    expect(scopeForPaths(["packages/ui/brand/logo.svg", path], () => packages)).toMatchObject({
      kind: "packages",
      packages: ["@waitron/ui"],
    });
  });
  it.each([null, ...readers.map((_, i) => packages.filter((__, at) => at !== i))])(
    "fails closed for missing readers: %j",
    (members) => {
      expect(scopeForPaths(["packages/ui/brand/logo.svg"], () => members).kind).toBe("global");
    },
  );
});

describe("staff guide pull requests", () => {
  const page = "apps/server/src/guide/gl/setup.md";
  const test = "apps/server/src/guide-content.test.ts";
  const members = [
    ...WORKSPACE,
    { dir: "apps/setup", name: "@waitron/setup" },
    { dir: "apps/till", name: "@waitron/till" },
  ];
  const select = (...paths) => scopeForPaths(paths, workspace(members), true);

  it("separates pages and flags guide tests for typechecking only on request", () => {
    expect(select(page)).toMatchObject({ kind: "documentation", guides: true, guideTests: false });
    expect(select(test, page, "docs/backlog.md")).toMatchObject({
      kind: "documentation",
      guides: true,
      guideTests: true,
    });
    expect(select("apps/server/src/guide-new.test.ts")).toMatchObject({
      kind: "documentation",
      guides: true,
      guideTests: true,
    });
    expect(scopeForPaths([page], workspace())).toMatchObject({ packages: ["@waitron/server"] });
  });

  it.each([
    ["apps/setup/src/i18n/strings/restore-gl.ts", ["@waitron/setup"]],
    ["apps/till/src/app.ts", ["@waitron/till"]],
    ["apps/server/src/guide-pages.ts", ["@waitron/server"]],
    ["apps/server/src/guide/helper.ts", ["@waitron/server"]],
    ["apps/server/src/moved.md", ["@waitron/server"]],
  ])("keeps the normal readers of %s alongside guides", (other, packages) => {
    const scope = select(page, test, other);
    expect(scope).toMatchObject({ kind: "packages", packages });
    if (packages.includes("@waitron/server")) expect(scope).not.toHaveProperty("guides");
    else expect(scope.guides).toBe(true);
  });

  it("keeps unknown paths and an undetermined diff global", () => {
    const scope = select(page, "unknown.txt");
    expect(scope.kind).toBe("global");
    expect(scope).not.toHaveProperty("guides");
    expect(select("")).toMatchObject({ kind: "global" });
  });
});
