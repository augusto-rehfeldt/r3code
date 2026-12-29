#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot build step; synchronous Node APIs keep it small.
// Rebrands a merged R3 Code tree: user-visible "T3 Code" and "T3" become "R3", the T of the wordmark
// becomes an R, the icons come from branding/r3, and the GT catalogs follow with their
// translations kept. Runs after the R3 branches are merged and dependencies are installed, before
// the build. Idempotent; needs no network. TRADEMARK.md asks published forks to drop T3 branding.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "..");
const at = (path: string) => NodePath.join(root, path);

const SOURCE_ROOTS = [
  "apps/web/src",
  "apps/desktop/src",
  "apps/mobile/src",
  "apps/mobile-nitro/src",
  "apps/server/src",
  // Recorded provider sessions and the playbook a test compares, so the rebranded tree tests clean.
  "apps/server/replays",
  "apps/server/testkit",
  ".github/triage",
  "packages",
];
const EXTRA_FILES = [
  "apps/web/index.html",
  "apps/web/public/manifest.webmanifest",
  "apps/mobile/app.config.ts",
];
const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".mjs",
  ".js",
  ".html",
  ".webmanifest",
  ".ndjson",
  ".md",
]);
// Names of earlier installs and data folders, which must keep matching what is on disk, and
// release wiring that the r3 CLI release branch owns.
const KEEP_FILES = new Set([
  "apps/desktop/src/app/DesktopUserData.ts",
  "apps/desktop/src/app/DesktopLegacyLocalStorage.ts",
  "packages/shared/src/cliRelease.ts",
  // Matches an error text that older servers send.
  "packages/client-runtime/src/errors/transport.ts",
  // Tests whose "T3 Code" is user input the code under test matches, not the product name.
  "apps/server/src/speech/customWords.test.ts",
  "packages/client-runtime/src/authorization/remote.test.ts",
  "packages/shared/src/paletteSearch.test.ts",
  "packages/shared/src/speech.test.ts",
  "packages/shared/src/t3McpToolPresentation.test.ts",
]);
const PRODUCT = /T3 Code(?! \(Alpha\))/g;
// "T3" alone in copy. Code that spells it (`T3.x`, `T3:`, `= T3;`, `-Namespace T3`) stays, and so do
// upstream's own services and people: R3 has no Connect, and feedback does reach the T3 team.
const SHORT_NAME =
  /(?:(?<=\\n)|(?<![\w@/.$+-]|Namespace |= ))T3(?![\w/;:=+-]|\.\w)(?! Code\b)(?!\s+(?:Connect|Chat|Tools|team|account|Account)\b)/g;
// Translations also attach words with a hyphen ("T3-Ordner").
const TRANSLATED_SHORT_NAME = /(?:(?<=\\n)|(?<![\w@/.$+]))T3(?![\w/]|[ -](?:Code|Connect|Chat)\b)/g;
const CATALOG_APPS = ["apps/web", "apps/mobile", "apps/desktop"];

const T_PATH = "M33.4509 93V47.56H15.5309V37H64.3309V47.56H46.4109V93H33.4509Z";
// Outer contour clockwise and bowl counter-clockwise, so the bowl stays open under nonzero fill.
const R_PATH =
  "M15.5309 37H42.6C55.9 37 63.6 44.3 63.6 55.2C63.6 62.7 59.8 68.2 53.3 70.8L64.4 93H50.9L40.5 72.8H28.5V93H15.5309ZM28.5 47.4V62.6H41.9C47.6 62.6 50.5 59.9 50.5 55C50.5 50.1 47.6 47.4 41.9 47.4Z";
const T_PATH_ANDROID = "M33.4509,93V47.56H15.5309V37H64.3309V47.56H46.4109V93H33.4509Z";
const R_PATH_ANDROID =
  "M15.5309,37H42.6C55.9,37 63.6,44.3 63.6,55.2C63.6,62.7 59.8,68.2 53.3,70.8L64.4,93H50.9L40.5,72.8H28.5V93H15.5309ZM28.5,47.4V62.6H41.9C47.6,62.6 50.5,59.9 50.5,55C50.5,50.1 47.6,47.4 41.9,47.4Z";

function git(args: string[]): string[] {
  const result = NodeChildProcess.spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.split("\n").filter(Boolean);
}

function rewrite(path: string, change: (text: string) => string): boolean {
  const before = NodeFS.readFileSync(at(path), "utf8");
  const after = change(before);
  if (after === before) return false;
  NodeFS.writeFileSync(at(path), after);
  return true;
}

// Gives the mobile app its own package, link scheme and Expo identity, so it installs beside T3 Code
// and upstream's updates never replace R3's code. `t3code` stays a second scheme for pairing links.
// R3_MOBILE_UPDATE_URL and _CERTIFICATE enable R3's own updates (scripts/r3-android-update.mjs).
function isolateMobileApp(): boolean {
  const updateUrl = process.env.R3_MOBILE_UPDATE_URL;
  const androidBuild = Number(process.env.R3_ANDROID_VERSION_CODE ?? 2);
  if (!Number.isInteger(androidBuild) || androidBuild < 1 || androidBuild > 2100000000) {
    throw new Error("Invalid R3_ANDROID_VERSION_CODE");
  }
  const updates = updateUrl
    ? `  updates: {
    url: ${JSON.stringify(updateUrl)},
    checkAutomatically: "ON_LOAD",
    fallbackToCacheTimeout: 0,
    codeSigningCertificate: ${JSON.stringify(process.env.R3_MOBILE_UPDATE_CERTIFICATE)},
    codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" },
  },
`
    : "  updates: { enabled: false },\n";
  const path = "apps/mobile/app.config.ts";
  const changed = rewrite(path, (text) =>
    text
      .replaceAll(`"com.t3tools.t3code`, `"com.r3code.mobile`)
      .replace(
        /    package: variant\.androidPackage,(?:\n    versionCode: \d+,)?/,
        `    package: variant.androidPackage,\n    versionCode: ${androidBuild},`,
      )
      .replace(/scheme: "t3code(-dev|-preview)?"/g, `scheme: "r3code$1"`)
      .replace("  scheme: variant.scheme,", `  scheme: [variant.scheme, "t3code"],`)
      .replace(/  updates: \{\n[\s\S]*?\n  \},\n/, () => updates)
      .replace(/    intentFilters: \[\n[\s\S]*?\n    \],\n/, "")
      // expo-observe throws while the app loads without a project ID, and nothing may reach
      // upstream's crash reports, so it gets one that names no project and an unresolvable host.
      .replace(/projectId: "[^"]*"/, 'projectId: "00000000-0000-4000-8000-000000000000"')
      .replace(
        "observe: { endpointUrl: observeEndpointUrl }",
        'observe: { endpointUrl: "https://observe.invalid" }',
      )
      .replace(`  owner: "pingdotgg",\n`, ""),
  );
  const config = NodeFS.readFileSync(at(path), "utf8");
  const left = ["com.t3tools", "u.expo.dev", "d763fcb8", "pingdotgg", "intentFilters"].filter(
    (value) => config.includes(value),
  );
  if (left.length > 0) throw new Error(`${path} still names upstream's app: ${left.join(", ")}`);
  return changed;
}

// Upstream's sign-in only accepts upstream's app IDs, so R3 could never finish it. Without a cloud
// config the app hides the sign-in and pairs directly. The values stay in app.config.ts, where
// removing them would change the runtime version and cut installed APKs off from updates.
function turnOffMobileCloud(): boolean {
  const path = "apps/mobile/src/features/cloud/publicConfig.ts";
  const changed = rewrite(path, (text) =>
    text
      .replace(`import Constants from "expo-constants";\n`, "")
      .replace("extra: ExpoExtra = Constants.expoConfig?.extra", "extra?: ExpoExtra"),
  );
  if (NodeFS.readFileSync(at(path), "utf8").includes("Constants")) {
    throw new Error(`${path} still reads upstream's cloud config`);
  }
  return changed;
}

function rebrandText(text: string): string {
  return text
    .replace(PRODUCT, "R3 Code")
    .replaceAll("T3-Code", "R3-Code")
    .replace(SHORT_NAME, "R3");
}

function renameProduct(): number {
  const files = [
    ...git(["ls-files", "--", ...SOURCE_ROOTS]).filter(
      (path) =>
        SOURCE_EXTENSIONS.has(NodePath.extname(path)) &&
        (!path.startsWith("packages/") || path.split("/")[2] === "src") &&
        !KEEP_FILES.has(path),
    ),
    ...EXTRA_FILES.filter((path) => NodeFS.existsSync(at(path))),
  ];
  let changed = 0;
  for (const path of files) {
    const shortName = !EXTRA_FILES.includes(path);
    const renamed = rewrite(path, (text) => {
      const next = text.replace(PRODUCT, "R3 Code");
      return shortName ? next.replace(SHORT_NAME, "R3") : next;
    });
    if (renamed) changed += 1;
  }
  return changed;
}

// The copy lint knows the product name as a proper noun; teach it the new one.
function teachCopyLint(): boolean {
  return rewrite("oxlint-plugin-t3code/rules/no-untranslated-copy.ts", (text) =>
    text.includes(`"R3 Code",`)
      ? text
      : text.replace(`  "T3 Code",\n`, `  "T3 Code",\n  "R3 Code",\n`),
  );
}

function swapWordmark(): number {
  const files = git([
    "grep",
    "-l",
    "M33.4509",
    "--",
    ".",
    ":!apps/marketing",
    ":!apps/docs",
    ":!scripts",
  ]);
  let changed = 0;
  for (const path of files) {
    const swapped = rewrite(path, (text) =>
      text.replaceAll(T_PATH, R_PATH).replaceAll(T_PATH_ANDROID, R_PATH_ANDROID),
    );
    if (swapped) changed += 1;
  }
  return changed;
}

type Catalog = Record<string, unknown>;
const readCatalog = (path: string): Catalog => JSON.parse(NodeFS.readFileSync(at(path), "utf8"));
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * GT keys hash the source text, so renamed strings get new keys. gt generate rewrites every
 * catalog and drops the translations of renamed strings; instead the old files are kept and each
 * renamed key is moved in place, its translations rebranded like the source.
 */
function remapCatalogs(app: string): number {
  const dir = `${app}/src/i18n/translations`;
  const files = NodeFS.readdirSync(at(dir)).filter((name) => name.endsWith(".json"));
  const before = new Map(
    files.map((name) => [name, NodeFS.readFileSync(at(`${dir}/${name}`), "utf8")]),
  );
  const gt = NodeChildProcess.spawnSync(
    process.execPath,
    ["node_modules/gt/bin/main.js", "generate"],
    {
      cwd: at(app),
      encoding: "utf8",
    },
  );
  if (gt.status !== 0) throw new Error(`${app}: gt generate failed\n${gt.stdout}${gt.stderr}`);
  const generated = readCatalog(`${dir}/en.json`);
  const old: Catalog = JSON.parse(before.get("en.json")!);
  const removed = Object.keys(old).filter((key) => !(key in generated));
  const added = Object.keys(generated).filter((key) => !(key in old));
  const renames = new Map<string, string>();
  for (const key of added) {
    const source = removed.find(
      (candidate) =>
        !renames.has(candidate) &&
        sameJson(JSON.parse(rebrandText(JSON.stringify(old[candidate]))), generated[key]),
    );
    if (source === undefined) {
      throw new Error(
        `${app}: new string ${JSON.stringify(generated[key])} is not a rebranded one`,
      );
    }
    renames.set(source, key);
  }
  for (const [name, text] of before) {
    let next = text;
    for (const [from, to] of renames) next = next.replace(`"${from}":`, `"${to}":`);
    const catalog: Catalog = JSON.parse(rebrandText(next));
    for (const key of renames.values()) {
      // A source that also names an upstream service or team keeps that name in its translations.
      if (!(key in catalog) || JSON.stringify(generated[key]).includes("T3")) continue;
      catalog[key] = JSON.parse(JSON.stringify(catalog[key]).replace(TRANSLATED_SHORT_NAME, "R3"));
    }
    NodeFS.writeFileSync(at(`${dir}/${name}`), `${JSON.stringify(catalog, null, 2)}\n`);
  }
  if (!sameJson(sortKeys(readCatalog(`${dir}/en.json`)), sortKeys(generated))) {
    throw new Error(`${app}: remapped en.json does not match the generated catalog`);
  }
  return renames.size;
}

function sortKeys(catalog: Catalog): Catalog {
  return Object.fromEntries(Object.entries(catalog).sort(([a], [b]) => a.localeCompare(b)));
}

function copyBranding(): number {
  const base = at("branding/r3");
  let copied = 0;
  for (const entry of NodeFS.readdirSync(base, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || entry.name === "generate-icons.mjs") continue;
    const source = NodePath.join(entry.parentPath, entry.name);
    const target = at(NodePath.relative(base, source));
    NodeFS.mkdirSync(NodePath.dirname(target), { recursive: true });
    NodeFS.copyFileSync(source, target);
    copied += 1;
  }
  return copied;
}

if (process.argv.includes("--renderer-only")) {
  // The incremental builder supplies a web-only tree and reuses the verified catalogs.
  if (NodeFS.existsSync(at("apps/server")) || !NodeFS.existsSync(at("apps/web/src"))) {
    throw new Error("Expected an isolated frontend workspace");
  }
  renameProduct();
  swapWordmark();
  copyBranding();
} else {
  try {
    console.log(`r3-rebrand: renamed the product in ${renameProduct()} files`);
    if (isolateMobileApp()) console.log("r3-rebrand: gave the mobile app its own identity");
    if (turnOffMobileCloud()) console.log("r3-rebrand: turned off the mobile app's cloud sign-in");
    if (teachCopyLint()) console.log("r3-rebrand: added R3 Code to the copy lint's proper nouns");
    console.log(`r3-rebrand: swapped the wordmark in ${swapWordmark()} files`);
    for (const app of CATALOG_APPS) {
      console.log(`r3-rebrand: moved ${remapCatalogs(app)} catalog keys in ${app}`);
    }
    console.log(`r3-rebrand: copied ${copyBranding()} icons`);
  } catch (error) {
    console.error(`r3-rebrand: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
