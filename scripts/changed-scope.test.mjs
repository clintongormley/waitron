import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADJUSTMENTS_PACKAGE,
  DASHBOARD_PACKAGE,
  FISCAL_VERIFACTU_PACKAGE,
  HEAVY_PACKAGE,
  OWN_SHARD_PACKAGES,
  PACKAGES_WITHOUT_TESTS,
  SCOPE_GATES,
  SERVER_PACKAGE,
  SETUP_PACKAGE,
  STAFFING_PACKAGE,
  TILL_PACKAGE,
  UI_PACKAGE,
  VENUE_SERVICE_PACKAGE,
  classify,
  gateOutputs,
  isImageInputPath,
  isInertPath,
  isRootScopePath,
  packagesInScope,
} from "./changed-scope.mjs";

describe("isInertPath", () => {
  it.each(["docs/backlog.md", "docs/superpowers/specs/some-design.md", "docs/compliance/x.md"])(
    "treats %s as inert",
    (path) => {
      expect(isInertPath(path)).toBe(true);
    },
  );

  it.each(["CLAUDE.md", "README.md", "CONTRIBUTING.md", "DESIGN.md"])(
    "treats the root-level %s as inert",
    (path) => {
      expect(isInertPath(path)).toBe(true);
    },
  );

  it.each([".claude/rules/data.md", ".claude/rules/ui.md"])(
    "treats the area rule file %s as inert, like the root CLAUDE.md",
    (path) => {
      expect(isInertPath(path)).toBe(true);
    },
  );

  it.each([
    ".codex/config.toml",
    ".vscode/settings.json",
    ".impeccable/design.json",
    ".gitignore",
    ".editorconfig",
  ])("treats the root config %s as inert", (path) => {
    expect(isInertPath(path)).toBe(true);
  });

  it.each([
    "packages/db/src/index.ts",
    "packages/db/README.md",
    "apps/server/README.md",
    ".github/workflows/ci.yml",
    ".husky/pre-push",
    "pnpm-workspace.yaml",
    "pnpm-lock.yaml",
    "eslint.config.js",
    ".prettierignore",
  ])("treats %s as code", (path) => {
    expect(isInertPath(path)).toBe(false);
  });

  // The root-config rule is ROOT-ONLY: the same names inside a package are that package's files,
  // and a package's `.gitignore` decides what its build and test runs can see.
  it.each(["packages/db/.gitignore", "apps/till/.vscode/x.json"])(
    "treats %s as code, because the root-config rule does not reach inside a package",
    (path) => {
      expect(isInertPath(path)).toBe(false);
    },
  );
});

describe("isRootScopePath", () => {
  // The repository's own machinery. It is CODE — isInertPath says so — but it gives the ROOT Vitest
  // project work and gives no package any CI work; the files a member depends on are in
  // ROOT_SCOPE_CONSUMERS, and the ones every package's tests load in GLOBAL_ROOT_FILES.
  it.each([
    "scripts/changed-scope.mjs",
    "scripts/english-only.test.ts",
    ".husky/pre-push",
    ".github/workflows/ci.yml",
  ])("treats %s as root scope", (path) => {
    expect(isRootScopePath(path)).toBe(true);
  });

  // Root config every package inherits. Each of these can change what every package builds, lints
  // or tests, so it must keep forcing a global run rather than resolving to the root project.
  it.each([
    "pnpm-lock.yaml",
    "package.json",
    "pnpm-workspace.yaml",
    "tsconfig.base.json",
    "eslint.config.js",
    "vitest.config.ts",
    ".prettierrc.json",
    ".prettierignore",
  ])("treats the global root config %s as NOT root scope", (path) => {
    expect(isRootScopePath(path)).toBe(false);
  });

  // ROOT-ONLY, exactly as the inert-config rule is: a package's own `scripts/` is that package's,
  // and its files belong to its suite rather than to the repo-level one.
  it.each(["packages/db/scripts/copy-migrations.mjs", "apps/server/scripts/dev-setup.ts"])(
    "treats %s as NOT root scope, because the rule does not reach inside a package",
    (path) => {
      expect(isRootScopePath(path)).toBe(false);
    },
  );

  it.each(["packages/db/src/index.ts", "docs/backlog.md"])(
    "treats %s as NOT root scope",
    (path) => {
      expect(isRootScopePath(path)).toBe(false);
    },
  );
});

describe("isImageInputPath", () => {
  it("rebuilds the image when the tunnel container smoke changes", () => {
    expect(isImageInputPath("scripts/tunnel-container-smoke.sh")).toBe(true);
  });
  it.each([
    "scripts/bundle-node.mjs",
    "scripts/npm-bundle-notices.mjs",
    "apps/till/vite.config.ts",
    "apps/dashboard/vite.config.ts",
    "apps/setup/vite.config.ts",
  ])("builds the images when the bundled-notice input %s changes", (path) => {
    expect(isImageInputPath(path)).toBe(true);
  });
  // Match the WHOLE directory, not a named-file allowlist: too broad only re-runs the smoke on a
  // deploy/README.md edit, while too narrow would silently skip the smoke on a NEW image-input file
  // nobody remembered to list.
  it.each(["deploy/Dockerfile", "deploy/compose.yml", "deploy/waitron.sh", "deploy/.env.example"])(
    "treats %s as an image input",
    (path) => {
      expect(isImageInputPath(path)).toBe(true);
    },
  );

  it("treats a deploy/ doc as an image input too, matching the whole directory", () => {
    expect(isImageInputPath("deploy/README.md")).toBe(true);
  });

  // Image-smoke's stand-in BlueZ and its pairing driver live outside deploy/, and image-smoke is the
  // only place either meets bluetoothctl.
  it.each(["scripts/fake-bluez.py", "scripts/bluetoothctl-pair.mjs"])(
    "treats %s, which image-smoke runs, as an image input",
    (path) => {
      expect(isImageInputPath(path)).toBe(true);
    },
  );

  it("treats the print agent's Bluetooth sender, which the image copies and image-smoke runs, as an image input", () => {
    expect(isImageInputPath("apps/print-agent/src/rfcomm-send.py")).toBe(true);
  });

  it.each([
    "scripts/is-main-script.mjs",
    "scripts/backup-verification-runtime.mjs",
    "scripts/box/release-list.mjs",
    "scripts/box/upgrades/contracts.mjs",
  ])("treats %s, which the image's bundle-node.mjs imports, as an image input", (path) => {
    expect(isImageInputPath(path)).toBe(true);
  });

  // Reads image-smoke.yml as TEXT and sees only literal `scripts/…` paths, so a script reached
  // through a variable or outside `scripts/` is invisible to it.
  it("treats every scripts/ file image-smoke.yml names as an image input", () => {
    const workflow = readFileSync(
      join(import.meta.dirname, "..", ".github", "workflows", "image-smoke.yml"),
      "utf8",
    );
    const named = [
      ...new Set(
        [...workflow.matchAll(/scripts\/[\w./-]+/g)].map((match) => match[0].replace(/\.+$/, "")),
      ),
    ];

    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((path) => !isImageInputPath(path))).toEqual([]);
  });

  it.each([
    "packages/db/src/index.ts",
    "apps/server/src/index.ts",
    "docs/backlog.md",
    ".github/workflows/ci.yml",
    "deployment/x.ts",
    "scripts/changed-scope.mjs",
  ])("treats %s as NOT an image input", (path) => {
    expect(isImageInputPath(path)).toBe(false);
  });
});

describe("classify", () => {
  it("reports no code work when every path is inert", () => {
    expect(classify(["docs/backlog.md", "CLAUDE.md"]).code).toBe(false);
  });

  it("reports code work when a single path is not inert", () => {
    expect(classify(["docs/backlog.md", "CLAUDE.md", "packages/db/src/index.ts"]).code).toBe(true);
  });

  // Fails CLOSED: an empty list means we could not work out what changed, not that nothing did.
  it("reports code work for an empty path list", () => {
    const result = classify([]);
    expect(result.code).toBe(true);
    expect(result.reason).toMatch(/no changed paths/i);
  });

  it("ignores blank lines, which a git diff pipe can produce", () => {
    expect(classify(["docs/backlog.md", "", "  "]).code).toBe(false);
  });

  it("explains itself by naming the first non-inert path", () => {
    expect(classify(["docs/a.md", "packages/db/src/index.ts"]).reason).toContain(
      "packages/db/src/index.ts",
    );
  });

  it("only audited prose skips package checks", () => {
    for (const file of [
      "bench/box-installer/README.md",
      "bench/real-upgrade/README.md",
      "deploy/README.md",
      "deploy/tunnel/README.md",
      "deploy/third-party/README.md",
      "deploy/third-party/iosevka/README.md",
      "deploy/third-party/iosevka/LICENSE.md",
      "deploy/third-party/noto-sans/README.md",
      "deploy/third-party/noto-sans-mono/README.md",
      "deploy/third-party/unicode-cldr/README.md",
    ])
      expect(classify([file]).code, file).toBe(false);
    for (const file of [
      "deploy/third-party/nutrition-icons/README.md",
      "deploy/new/README.md",
      "bench/new/README.md",
    ])
      expect(classify([file]).code, file).toBe(true);
  });

  it("classifies deploy/ as code, so a Dockerfile change still reaches the image job", () => {
    expect(classify(["deploy/Dockerfile"]).code).toBe(true);
    expect(classify(["deploy/compose.yml"]).code).toBe(true);
  });
});

const ls = (...names) => JSON.stringify(names.map((name) => ({ name })));

describe("packagesInScope", () => {
  it("reads the package names out of a pnpm ls result", () => {
    expect(packagesInScope(ls("@waitron/db", "@waitron/payments"))).toEqual(
      new Set(["@waitron/db", "@waitron/payments"]),
    );
  });

  // `pnpm ls --json` reports its OWN failures as valid JSON on stdout — this is the literal shape
  // of `pnpm --filter "" ls --json` on pnpm 9.15.0. It parses, so only the array-shape check tells
  // it apart from a real result, and `null` (not the empty set) is what makes gateOutputs run
  // everything rather than skip everything.
  it("returns null for pnpm's own error object, which is valid JSON", () => {
    const pnpmError = '{"error":{"code":"pnpm","message":"Unsupported package selector: …"}}';
    expect(packagesInScope(pnpmError)).toBeNull();
  });

  it("reads an empty result as an empty scope, which means nothing matched", () => {
    expect(packagesInScope("")).toEqual(new Set());
    expect(packagesInScope("   ")).toEqual(new Set());
    expect(packagesInScope("[]")).toEqual(new Set());
  });

  it("returns null when the output cannot be parsed", () => {
    expect(packagesInScope("No projects matched the filters")).toBe(null);
  });
});

describe("gateOutputs", () => {
  /** The gate lines as an object, so a test can assert one gate without pinning the others' order. */
  const gates = (inScope) =>
    Object.fromEntries(
      gateOutputs(inScope)
        .split("\n")
        .map((line) => {
          const [name, value] = line.split("=");
          return [name, value];
        }),
    );

  it("emits one line per gate, in SCOPE_GATES order", () => {
    expect(gateOutputs(new Set()).split("\n")).toEqual(
      SCOPE_GATES.map((gate) => `${gate.output}=false`),
    );
  });

  it("runs the heavy shard when @waitron/db is in the resolved scope, and not otherwise", () => {
    expect(gates(packagesInScope(ls("@waitron/db", "@waitron/payments"))).heavy).toBe("true");
    expect(gates(packagesInScope(ls("@waitron/payments", "@waitron/server"))).heavy).toBe("false");
    expect(gates(packagesInScope("")).heavy).toBe("false");
  });

  it("runs the ui shard when @waitron/ui is in the resolved scope, and not otherwise", () => {
    expect(gates(packagesInScope(ls("@waitron/ui", "@waitron/payments"))).ui).toBe("true");
    expect(gates(packagesInScope(ls("@waitron/db", "@waitron/payments"))).ui).toBe("false");
    expect(gates(packagesInScope("")).ui).toBe("false");
  });

  // test-ui runs whichever of the pair is in scope, so each package has a gate of its own.
  it.each([
    [["@waitron/ui"], { ui: "true", ui_core: "false" }],
    [["@waitron/ui-core"], { ui: "false", ui_core: "true" }],
    [["@waitron/ui", "@waitron/ui-core"], { ui: "true", ui_core: "true" }],
    [["@waitron/db", "@waitron/ui-core"], { ui: "false", ui_core: "true" }],
  ])("gives %j the ui and ui_core gates %j", (names, want) => {
    const { ui, ui_core } = gates(packagesInScope(ls(...names)));
    expect({ ui, ui_core }).toEqual(want);
  });

  it("runs the till shard when @waitron/till is in the resolved scope, and not otherwise", () => {
    expect(gates(packagesInScope(ls("@waitron/till", "@waitron/payments"))).till).toBe("true");
    expect(gates(packagesInScope(ls("@waitron/db", "@waitron/payments"))).till).toBe("false");
    expect(gates(packagesInScope("")).till).toBe("false");
  });

  it("runs the dashboard shard when @waitron/dashboard is in the resolved scope, and not otherwise", () => {
    expect(gates(packagesInScope(ls("@waitron/dashboard", "@waitron/payments"))).dashboard).toBe(
      "true",
    );
    expect(gates(packagesInScope(ls("@waitron/db", "@waitron/payments"))).dashboard).toBe("false");
    expect(gates(packagesInScope("")).dashboard).toBe("false");
  });

  it("runs the server shard when @waitron/server is in the resolved scope, and not otherwise", () => {
    expect(gates(packagesInScope(ls("@waitron/server", "@waitron/payments"))).server).toBe("true");
    expect(gates(packagesInScope(ls("@waitron/db", "@waitron/payments"))).server).toBe("false");
    expect(gates(packagesInScope("")).server).toBe("false");
  });

  it("runs the fiscal-verifactu shard when @waitron/fiscal-verifactu is in scope, and not otherwise", () => {
    expect(
      gates(packagesInScope(ls("@waitron/fiscal-verifactu", "@waitron/db"))).fiscal_verifactu,
    ).toBe("true");
    expect(gates(packagesInScope(ls("@waitron/db", "@waitron/core"))).fiscal_verifactu).toBe(
      "false",
    );
    expect(gates(packagesInScope("")).fiscal_verifactu).toBe("false");
  });

  // light_a and light_b are the two gates that are NOT membership of a named package: each fires
  // when the resolved scope holds a package in its bin (LIGHT_A_PACKAGES / LIGHT_B_PACKAGES) that
  // declares tests. @waitron/core is in bin A, @waitron/menu in bin B.
  it("assigns the contract package only to light A", () => {
    const contract = gates(packagesInScope(ls("@waitron/contract")));
    expect(contract.light_a).toBe("true");
    expect(contract.light_b).toBe("false");
  });

  it("selects only the light B test bin for an orders-and-sales package change", () => {
    const { light_a, light_b, server } = gates(packagesInScope(ls("@waitron/orders-sales")));
    expect({ light_a, light_b, server }).toEqual({
      light_a: "false",
      light_b: "true",
      server: "false",
    });
  });

  it("runs light_a for a bin-A package and light_b for a bin-B package", () => {
    const a = gates(packagesInScope(ls("@waitron/core")));
    expect(a.light_a).toBe("true");
    expect(a.light_b).toBe("false");

    const b = gates(packagesInScope(ls("@waitron/menu")));
    expect(b.light_a).toBe("false");
    expect(b.light_b).toBe("true");

    // A scope spanning both bins runs both, and an own-shard package alongside a bin package does
    // not suppress that bin's gate.
    const both = gates(packagesInScope(ls("@waitron/core", "@waitron/menu", "@waitron/db")));
    expect(both.light_a).toBe("true");
    expect(both.light_b).toBe("true");
  });

  // The rows that separate a light gate from a membership gate in the other direction: the package
  // IS in scope, and both light shards still have nothing to do, because each subtracts every
  // package that has a shard of its own.
  it.each([
    ["@waitron/db", ["@waitron/db"]],
    ["@waitron/ui", ["@waitron/ui"]],
    ["@waitron/till", ["@waitron/till"]],
    ["@waitron/dashboard", ["@waitron/dashboard"]],
    ["@waitron/setup", ["@waitron/setup"]],
    ["@waitron/venue-service", ["@waitron/venue-service"]],
    ["@waitron/server", ["@waitron/server"]],
    ["@waitron/fiscal-verifactu", ["@waitron/fiscal-verifactu"]],
    ["every package that has its own shard", OWN_SHARD_PACKAGES],
  ])("skips both light shards when the whole scope is %s", (_label, names) => {
    const g = gates(packagesInScope(ls(...names)));
    expect(g.light_a).toBe("false");
    expect(g.light_b).toBe("false");
  });

  it("skips both light shards for a scope that matched nothing", () => {
    for (const empty of ["", "[]"]) {
      const g = gates(packagesInScope(empty));
      expect(g.light_a).toBe("false");
      expect(g.light_b).toBe("false");
    }
  });

  // A package with no `test:coverage` script gives its light shard nothing to do — it is subtracted
  // by pnpm rather than by a filter, but the shard is just as empty. The members of
  // PACKAGES_WITHOUT_TESTS are in bin B today, so this also proves they do not switch light_b on by
  // themselves. Nothing enforces that they stay in bin B, and this test would not notice if one
  // moved to bin A: a testless package leaves light_a false either way.
  it("does not switch a light gate on when its bin's only in-scope package declares no tests", () => {
    const g = gates(packagesInScope(ls(...PACKAGES_WITHOUT_TESTS)));
    expect(g.light_a).toBe("false");
    expect(g.light_b).toBe("false");
  });

  it("runs a light gate when a testful package joins a test-less one in the SAME bin", () => {
    // The testless members and @waitron/menu all live in bin B: a testless member must not
    // suppress a testful one.
    const g = gates(packagesInScope(ls(...PACKAGES_WITHOUT_TESTS, "@waitron/menu")));
    expect(g.light_a).toBe("false");
    expect(g.light_b).toBe("true");
  });

  // Fails closed like every other gate, and centrally: gateOutputs applies the `inScope === null`
  // check before any gate's predicate is called, so a gate cannot forget it. Asserted on the light
  // gates by name rather than only through the SCOPE_GATES-wide test below, which would keep passing
  // if a gate were removed from the list entirely.
  it("runs both light shards when the scope is unknown", () => {
    for (const unknown of [null, packagesInScope("No projects matched the filters")]) {
      const g = gates(unknown);
      expect(g.light_a).toBe("true");
      expect(g.light_b).toBe("true");
    }
  });

  // A package with its own single-package shard is subtracted by BOTH light shards, so it switches
  // its own gate on and neither light gate: the dedicated shards and the light shards cannot drift
  // into covering one package twice or neither. scripts/ci-workflow.test.mjs checks the other half
  // of that, against ci.yml's real filters and the real workspace.
  it.each([
    ["heavy", HEAVY_PACKAGE],
    ["ui", UI_PACKAGE],
    ["ui_core", "@waitron/ui-core"],
    ["till", TILL_PACKAGE],
    ["dashboard", DASHBOARD_PACKAGE],
    ["setup", SETUP_PACKAGE],
    ["customer_menu", "@waitron/customer-menu"],
    ["venue_service", VENUE_SERVICE_PACKAGE],
    ["server", SERVER_PACKAGE],
    ["fiscal_verifactu", FISCAL_VERIFACTU_PACKAGE],
    ["bookings", "@waitron/bookings"],
    ["media", "@waitron/media"],
    ["payments_stripe", "@waitron/payments-stripe"],
    ["payments_sumup", "@waitron/payments-sumup"],
    ["adjustments", ADJUSTMENTS_PACKAGE],
    ["staffing", STAFFING_PACKAGE],
    ["provisioning", "@waitron/provisioning"],
    ["identity", "@waitron/identity"],
    ["workforce", "@waitron/workforce"],
  ])(
    "gives a package with its own shard to the %s gate alone, never to a light gate",
    (gate, name) => {
      // toEqual, not toMatchObject: a key you do not list is never checked at all, and this
      // assertion's whole point is that ONE gate fires on this scope.
      expect(gates(packagesInScope(ls(name)))).toEqual({
        heavy: "false",
        ui: "false",
        ui_core: "false",
        contract: "false",
        till: "false",
        dashboard: "false",
        setup: "false",
        customer_menu: "false",
        venue_service: "false",
        server: "false",
        fiscal_verifactu: "false",
        bookings: "false",
        media: "false",
        payments_stripe: "false",
        payments_sumup: "false",
        adjustments: "false",
        staffing: "false",
        provisioning: "false",
        identity: "false",
        workforce: "false",
        light_a: "false",
        light_b: "false",
        shared: "false",
        [gate]: "true",
      });
    },
  );

  it("runs mutation-shared only when @waitron/shared is in the resolved scope", () => {
    expect(gates(packagesInScope(ls("@waitron/shared"))).shared).toBe("true");
    expect(gates(packagesInScope(ls("@waitron/db", "@waitron/payments"))).shared).toBe("false");
  });

  // A package in scope must not switch on a gate belonging to a different package.
  // @waitron/fiscal-verifactu has its own shard, so it switches `fiscal_verifactu` and neither
  // light gate; @waitron/shared is in bin A, so it switches light_a AND the `shared` mutation
  // gate (one package can legitimately switch on both); @waitron/server switches only `server`.
  it("keeps the gates independent of each other", () => {
    const scope = packagesInScope(
      ls("@waitron/shared", "@waitron/fiscal-verifactu", "@waitron/server"),
    );
    expect(gates(scope)).toEqual({
      heavy: "false",
      ui: "false",
      ui_core: "false",
      contract: "false",
      till: "false",
      dashboard: "false",
      setup: "false",
      customer_menu: "false",
      venue_service: "false",
      server: "true",
      fiscal_verifactu: "true",
      bookings: "false",
      media: "false",
      payments_stripe: "false",
      payments_sumup: "false",
      adjustments: "false",
      staffing: "false",
      provisioning: "false",
      identity: "false",
      workforce: "false",
      light_a: "true",
      light_b: "false",
      shared: "true",
    });
  });

  // Fails CLOSED, in both of the two ways the caller can say "no narrowing applies": an unparseable
  // pnpm ls result (packagesInScope returned null) and an unscoped run on main, where there is no
  // scope to resolve at all.
  it("runs every gate when the scope is unknown", () => {
    expect(gateOutputs(null).split("\n")).toEqual(SCOPE_GATES.map((gate) => `${gate.output}=true`));
    expect(gateOutputs(packagesInScope("No projects matched the filters"))).toBe(gateOutputs(null));
  });
});

// The exemption list is the one piece of this module that is a claim about the TREE rather than a
// rule about a scope, so it is checked against the real workspace instead of against a fixture.
// Both directions matter and both are one `pnpm ls` away: a stale entry silently weakens the guard
// in scripts/changed-packages.mjs, and a missing one makes a shard that ran nothing fail for a
// package whose author never meant to declare tests.
describe("PACKAGES_WITHOUT_TESTS", () => {
  const repoRoot = join(import.meta.dirname, "..");

  /** Every workspace member (never the root), as `{name, declares}`. */
  const members = () => {
    const ls = spawnSync("pnpm", ["ls", "-r", "--depth", "-1", "--json"], {
      encoding: "utf8",
      cwd: repoRoot,
    });
    expect(ls.status).toBe(0);

    return JSON.parse(ls.stdout)
      .filter((pkg) => resolve(pkg.path) !== resolve(repoRoot))
      .map((pkg) => ({
        name: pkg.name,
        declares:
          JSON.parse(readFileSync(join(pkg.path, "package.json"), "utf8")).scripts?.[
            "test:coverage"
          ] !== undefined,
      }));
  };

  it("lists exactly the workspace members that declare no test:coverage script", () => {
    expect(
      members()
        .filter((member) => !member.declares)
        .map((member) => member.name)
        .sort(),
    ).toEqual([...PACKAGES_WITHOUT_TESTS].sort());
  });
});

describe("SCOPE_GATES", () => {
  // The gate NAMES are the interface: ci.yml declares one `changes` output per entry and each gated
  // job reads one by name, and the `--unscoped` path emits this list verbatim.
  it("lists every gate, in the order the CLI emits them", () => {
    expect(SCOPE_GATES.map((gate) => gate.output)).toEqual([
      "heavy",
      "ui",
      "ui_core",
      "contract",
      "till",
      "dashboard",
      "setup",
      "customer_menu",
      "venue_service",
      "server",
      "fiscal_verifactu",
      "bookings",
      "media",
      "payments_stripe",
      "payments_sumup",
      "adjustments",
      "staffing",
      "provisioning",
      "identity",
      "workforce",
      "light_a",
      "light_b",
      "shared",
    ]);
  });

  it("gives every gate a predicate over the resolved scope", () => {
    for (const gate of SCOPE_GATES) expect(typeof gate.covers).toBe("function");
  });
});

// The CLI is only reachable by running the file, so these spawn it. What they add over the unit
// tests above is the part no exported function can show: WHICH STREAM each line goes to. The
// workflow appends this process's stdout straight to $GITHUB_OUTPUT, so a stray line there becomes
// a bogus job output — and the human-readable reason has to land on stderr for that to hold.
describe("the CLI", () => {
  const script = join(import.meta.dirname, "changed-scope.mjs");

  /** Runs the script with `input` on stdin, keeping its two streams apart. */
  const run = (input, ...args) => {
    const result = spawnSync(process.execPath, [script, ...args], { input, encoding: "utf8" });
    expect(result.status).toBe(0);
    return result;
  };

  it("answers every gate from one pnpm ls result", () => {
    expect(run(ls("@waitron/db", "@waitron/shared")).stdout).toBe(
      "heavy=true\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=true\nlight_b=false\nshared=true\n",
    );
    expect(run(ls("@waitron/payments")).stdout).toBe(
      "heavy=false\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=true\nlight_b=false\nshared=false\n",
    );
  });

  it("reports no light work for a scope that is only @waitron/db", () => {
    expect(run(ls("@waitron/db")).stdout).toBe(
      "heavy=true\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
  });

  it("reports no light work for a scope that is only @waitron/ui", () => {
    expect(run(ls("@waitron/ui")).stdout).toBe(
      "heavy=false\nui=true\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
  });

  it("reports no light work for a scope that is only @waitron/till", () => {
    expect(run(ls("@waitron/till")).stdout).toBe(
      "heavy=false\nui=false\nui_core=false\ncontract=false\ntill=true\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
  });

  it("reports no light work for a scope that is only @waitron/dashboard", () => {
    expect(run(ls("@waitron/dashboard")).stdout).toBe(
      "heavy=false\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=true\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
  });

  it("reports no light work for a scope that is only @waitron/setup", () => {
    expect(run(ls("@waitron/setup")).stdout).toBe(
      "heavy=false\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=true\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
  });

  it("reports no light work for a scope that is only @waitron/server", () => {
    expect(run(ls("@waitron/server")).stdout).toBe(
      "heavy=false\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=true\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
  });

  it("reports fiscal_verifactu work but no light work for a scope that is only @waitron/fiscal-verifactu", () => {
    expect(run(ls("@waitron/fiscal-verifactu")).stdout).toBe(
      "heavy=false\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=true\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
  });

  // An empty match is what `pnpm ls --json` really emits when the filter selects nothing: zero
  // bytes on stdout, zero on stderr, exit 0 — not `[]`, and no message.
  it("reads an empty pnpm ls result as no work for any gated job", () => {
    expect(run("").stdout).toBe(
      "heavy=false\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
  });

  // main has no scope to resolve, so there is no `pnpm ls` to run. The flag keeps gate names out of
  // the unscoped step: a new gate reaches main without an edit there, though the `changes` job's
  // `outputs` block in ci.yml still needs its line.
  //
  // A resolved scope is fed in anyway, and must be ignored: that is what shows the flag decides on
  // its own rather than falling through to whatever happens to be on stdin.
  it("emits every gate for an unscoped run, ignoring stdin entirely", () => {
    expect(run(ls("@waitron/payments"), "--unscoped").stdout).toBe(
      "heavy=true\nui=true\nui_core=true\ncontract=true\ntill=true\ndashboard=true\nsetup=true\ncustomer_menu=true\nvenue_service=true\nserver=true\nfiscal_verifactu=true\nbookings=true\nmedia=true\npayments_stripe=true\npayments_sumup=true\nadjustments=true\nstaffing=true\nprovisioning=true\nidentity=true\nworkforce=true\nlight_a=true\nlight_b=true\nshared=true\n",
    );
    expect(run("", "--unscoped").stdout).toBe(
      "heavy=true\nui=true\nui_core=true\ncontract=true\ntill=true\ndashboard=true\nsetup=true\ncustomer_menu=true\nvenue_service=true\nserver=true\nfiscal_verifactu=true\nbookings=true\nmedia=true\npayments_stripe=true\npayments_sumup=true\nadjustments=true\nstaffing=true\nprovisioning=true\nidentity=true\nworkforce=true\nlight_a=true\nlight_b=true\nshared=true\n",
    );
  });

  it("fails closed to every gate when pnpm ls output cannot be parsed", () => {
    expect(run("No projects matched the filters").stdout).toBe(
      "heavy=true\nui=true\nui_core=true\ncontract=true\ntill=true\ndashboard=true\nsetup=true\ncustomer_menu=true\nvenue_service=true\nserver=true\nfiscal_verifactu=true\nbookings=true\nmedia=true\npayments_stripe=true\npayments_sumup=true\nadjustments=true\nstaffing=true\nprovisioning=true\nidentity=true\nworkforce=true\nlight_a=true\nlight_b=true\nshared=true\n",
    );
  });

  // `pnpm ls --json` reports its own failures as valid JSON on STDOUT, not as a diagnostic on
  // stderr. Getting this wrong means a pnpm failure reads as "no packages in scope" and every gated
  // job skips.
  it("fails closed when pnpm reports its own error as JSON on stdout", () => {
    const pnpmError = '{"error":{"code":"pnpm","message":"Unsupported package selector: …"}}';
    expect(run(pnpmError).stdout).toBe(
      "heavy=true\nui=true\nui_core=true\ncontract=true\ntill=true\ndashboard=true\nsetup=true\ncustomer_menu=true\nvenue_service=true\nserver=true\nfiscal_verifactu=true\nbookings=true\nmedia=true\npayments_stripe=true\npayments_sumup=true\nadjustments=true\nstaffing=true\nprovisioning=true\nidentity=true\nworkforce=true\nlight_a=true\nlight_b=true\nshared=true\n",
    );
  });

  it("treats a genuinely empty scope as empty, not as an error", () => {
    expect(run("[]").stdout).toBe(
      "heavy=false\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
    expect(run("").stdout).toBe(
      "heavy=false\nui=false\nui_core=false\ncontract=false\ntill=false\ndashboard=false\nsetup=false\ncustomer_menu=false\nvenue_service=false\nserver=false\nfiscal_verifactu=false\nbookings=false\nmedia=false\npayments_stripe=false\npayments_sumup=false\nadjustments=false\nstaffing=false\nprovisioning=false\nidentity=false\nworkforce=false\nlight_a=false\nlight_b=false\nshared=false\n",
    );
  });

  it("puts the reason on stderr, where it cannot reach $GITHUB_OUTPUT", () => {
    const { stdout, stderr } = run(ls("@waitron/db"));
    expect(stderr).toContain("changed-scope:");
    expect(stdout).not.toContain("changed-scope:");
  });
});
