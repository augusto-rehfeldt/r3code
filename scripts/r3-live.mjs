#!/usr/bin/env node
// Install named CSS patches via the existing theme watcher, never into a running ASAR.
import { execFileSync } from "node:child_process";
import {
  linkSync,
  mkdirSync,
  statSync,
  lstatSync,
  existsSync,
  realpathSync,
  readdirSync,
  renameSync,
  rmdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

const read = (path) => readFileSync(path, "utf8");
const data = join(process.env.T3CODE_HOME || join(homedir(), ".t3"), "userdata");
const install =
  process.env.R3CODE_INSTALL_DIR || join(process.env.LOCALAPPDATA ?? "", "Programs", "r3code");
const usage =
  "r3-live status | list | apply <name> <file.css> | remove <name> | frontend <bundled|pending|rollback|dist-folder>";

function publish(file) {
  // The native publisher validates theme size and external loads, locks and rolls back on failure.
  const args = ["theme", "set", file];
  if (process.platform !== "win32") {
    execFileSync("t3", args, { stdio: "inherit" });
    return;
  }
  const cli = join(install, "resources", "server.asar", "apps", "server", "dist", "bin.mjs");
  execFileSync(join(install, "R3 Code (Nightly).exe"), [cli, ...args], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      T3CODE_DESKTOP_CLI_LAUNCHER: "1",
    },
    stdio: "inherit",
    windowsHide: true,
  });
}

// Publish a whole compatible renderer. Desktop watches index.html, so only expose complete trees.
// Selecting the folder and granting trust always stays in the desktop's View menu.
function frontend(input) {
  if (!process.versions.electron && ["bundled", "pending"].includes(input)) {
    if (process.platform !== "win32") throw Error("Pass a web build directory instead.");
    execFileSync(join(install, "R3 Code (Nightly).exe"), [process.argv[1], "frontend", input], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: "inherit",
      windowsHide: true,
    });
    return;
  }
  const root = join(data, "..", "live-ui");
  const target = join(root, "current");
  const previous = join(root, "previous");
  const source =
    input === "rollback"
      ? previous
      : ["bundled", "pending"].includes(input)
        ? join(
            process.resourcesPath,
            input === "pending" ? ".local-update-pending" : "",
            "server.asar",
            "apps",
            "server",
            "dist",
            "client",
          )
        : resolve(input);
  const html = read(join(source, "index.html"));
  if (!/<script\b/i.test(html) || !statSync(join(source, "assets")).isDirectory())
    throw Error("Expected an R3 web build with index.html and assets.");
  mkdirSync(root, { recursive: true });
  const lock = join(root, ".publishing");
  mkdirSync(lock);
  try {
    for (const path of [target, previous]) {
      if (
        existsSync(path) &&
        (lstatSync(path).isSymbolicLink() || !existsSync(join(path, ".r3-live")))
      )
        throw Error(`Not a managed folder: ${path}`);
    }
    const stage = mkdtempSync(join(root, "build-"));
    try {
      function asset(src) {
        try {
          return readFileSync(src);
        } catch (error) {
          // Pending archives reuse the installed unpacked binaries and fonts.
          if (input !== "pending" || error.code !== "ENOENT") throw error;
          return readFileSync(
            join(
              process.resourcesPath,
              "server.asar.unpacked",
              "apps",
              "server",
              "dist",
              "client",
              src.slice(source.length),
            ),
          );
        }
      }
      let total = 0;
      let reused = 0;
      function copy(dir, out, old) {
        for (const name of readdirSync(dir)) {
          if (name === ".r3-live" && dir === source) continue;
          const src = join(dir, name),
            dest = join(out, name);
          const info = lstatSync(src);
          if (info.isDirectory()) {
            if (realpathSync(src) === realpathSync(root))
              throw Error("Build contains the destination.");
            mkdirSync(dest);
            copy(src, dest, join(old, name));
          } else if (info.isFile()) {
            total++;
            const bytes = asset(src);
            const prior = join(old, name);
            if (
              existsSync(prior) &&
              lstatSync(prior).isFile() &&
              realpathSync(prior).startsWith(
                realpathSync(target) + (process.platform === "win32" ? "\\" : "/"),
              ) &&
              readFileSync(prior).equals(bytes)
            ) {
              reused++;
              // Never link the external source or the watched index. All managed assets are immutable.
              if (name !== "index.html") {
                try {
                  linkSync(prior, dest);
                  continue;
                } catch {
                  // Filesystems without hard links can still publish a complete copy.
                }
              }
            }
            writeFileSync(dest, bytes);
          } else throw Error(`Not a regular build file: ${src}`);
        }
      }
      copy(source, stage, target);
      if (read(join(stage, "index.html")) !== html || read(join(source, "index.html")) !== html)
        throw Error("Build changed during publication. Retry.");
      for (const [, file] of html.matchAll(/(?:src|href)=["']\/?(assets\/[\w./-]+)["']/g)) {
        if (!existsSync(join(stage, file))) throw Error(`Missing asset: ${file}`);
      }
      console.log(`Verified ${total} files; ${reused} unchanged.`);
      if (
        total === reused &&
        readdirSync(target, { recursive: true, withFileTypes: true }).filter((item) =>
          item.isFile(),
        ).length ===
          total + 1
      ) {
        console.log("Frontend unchanged; no reload.");
        return;
      }
      writeFileSync(join(stage, ".r3-live"), "managed\n");
      rmSync(previous, { recursive: true, force: true });
      if (existsSync(target)) renameSync(target, previous);
      try {
        renameSync(stage, target);
      } catch (error) {
        if (existsSync(previous)) renameSync(previous, target);
        throw error;
      }
      console.log(
        `Frontend ready: ${target}\nView > Use Custom Frontend (only for trusted builds). Save unsent edits first.`,
      );
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  } finally {
    rmdirSync(lock);
  }
}

function main(args) {
  const [command, name, path] = args;
  if (!args.length || command === "--help") return console.log(usage);
  if (command === "status" && args.length === 1) {
    const desktop = join(data, "desktop-settings.json");
    const saved = existsSync(desktop) ? JSON.parse(read(desktop)).customFrontend : undefined;
    const pending = join(install, "resources", ".local-update-pending", "local-update.json");
    console.log(
      "Saved frontend:",
      saved?.directory ?? (saved?.server ? "custom server" : "bundled"),
    );
    console.log("Local frontend folder:", join(data, "..", "live-ui", "current"));
    const ticket = join(process.env.LOCALAPPDATA ?? "", "R3NightlyStage", "pending.json");
    const staged = existsSync(ticket) ? JSON.parse(read(ticket))[1] : undefined;
    console.log(
      "Pending desktop update:",
      staged ?? (existsSync(pending) ? JSON.parse(read(pending)).version : "none"),
    );
    return;
  }
  if (command === "frontend" && args.length === 2) return frontend(name);
  const settings = join(data, "settings.json");
  const selected = () => JSON.parse(read(settings)).defaultTheme;
  const id = selected();
  if (!id || !/^[a-z0-9-]+$/.test(id)) throw Error("Select a published environment theme first.");
  const themeFile = join(data, "themes", `${id}.json`);
  const original = read(themeFile);
  const theme = JSON.parse(original);
  const css = theme.css ?? "";
  if (command === "list" && args.length === 1) {
    console.log(
      `${id}:`,
      [...css.matchAll(/^\/\* r3-live:([a-z0-9-]+) \*\/$/gm)].map((m) => m[1]).join(", ") ||
        "(no patches)",
    );
    return;
  }
  if (
    !name ||
    !/^[a-z0-9-]{1,64}$/.test(name) ||
    !(
      (command === "apply" && args.length === 3 && path.endsWith(".css")) ||
      (command === "remove" && args.length === 2)
    )
  )
    throw Error(usage);
  const begin = `\n/* r3-live:${name} */\n`;
  const end = `\n/* /r3-live:${name} */`;
  const start = css.indexOf(begin);
  const stop = css.indexOf(end);
  if (
    start < 0 !== stop < 0 ||
    stop < start ||
    start !== css.lastIndexOf(begin) ||
    stop !== css.lastIndexOf(end)
  )
    throw Error("Ambiguous patch markers. Check the theme file.");
  let block = "";
  if (command === "apply") {
    const patch = read(path).trim();
    if (!patch || patch.includes("r3-live:")) throw Error("Empty CSS or reserved patch marker.");
    block = begin + patch + end;
  }
  const next = start < 0 ? css + block : css.slice(0, start) + block + css.slice(stop + end.length);
  if (css === next) return console.log("No change.");
  const dir = mkdtempSync(join(tmpdir(), "r3-live-"));
  try {
    const file = join(dir, `${id}.json`);
    writeFileSync(file, JSON.stringify({ ...theme, css: next }, null, 2));
    if (selected() !== id || read(themeFile) !== original) throw Error("Theme changed. Retry.");
    publish(file);
    if (JSON.parse(read(themeFile)).css !== next)
      throw Error("Could not verify the published CSS.");
    console.log(`${name}: ${block ? "applied" : "removed"} on ${id}.`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
