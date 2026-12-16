import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, chmodSync, rmSync, symlinkSync, lstatSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const INSTALL = fileURLToPath(new URL("../install.sh", import.meta.url));
const NAMES = ["agents", "questions"];
const source = (path) => readFileSync(fileURLToPath(new URL("../" + path, import.meta.url)), "utf8");

// A throwaway HOME with a stub `cmux` that only records its arguments.
function sandbox() {
  const root = mkdtempSync(join(tmpdir(), "agents-install-"));
  const home = join(root, "home");
  const bin = join(root, "bin");
  mkdirSync(home);
  mkdirSync(bin);
  const log = join(root, "cmux.log");
  writeFileSync(join(bin, "cmux"), `#!/bin/bash\necho "$*" >> "${log}"\n`);
  chmodSync(join(bin, "cmux"), 0o755);
  // cwd is the sandbox too, so writes relative to the working folder show up.
  const run = (...args) => execFileSync("bash", [INSTALL, ...args], {
    cwd: root,
    env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, TMPDIR: join(root, "tmp") },
    encoding: "utf8",
    stdio: "pipe",
  });
  const sidebars = join(home, ".config/cmux/sidebars");
  const cmuxLog = () => readFileSync(log, "utf8");
  const hook = join(home, ".config/cmux/hooks/questions-stop.mjs");
  return { root, home, sidebars, hook, run, cmuxLog };
}

// Every non-directory entry, symlinks included.
function filesUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1))
    .sort();
}

test("install writes only the sidebar files and validates each", () => {
  const s = sandbox();
  try {
    const out = s.run();
    assert.doesNotMatch(out, /hook/i);
    assert.equal(existsSync(join(s.home, ".config/cmux/hooks")), false);
    assert.deepEqual(filesUnder(s.root), [
      "bin/cmux", "cmux.log", "home/.config/cmux/sidebars/agents.js", "home/.config/cmux/sidebars/questions.js",
    ]);
    for (const name of NAMES) assert.equal(readFileSync(join(s.sidebars, name + ".js"), "utf8"), source(`sidebars/${name}.js`));
    assert.equal(s.cmuxLog(), "sidebar validate agents\nsidebar validate questions\n");
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("install --hook also writes the Stop hook and prints the settings entry to add", () => {
  const s = sandbox();
  try {
    const out = s.run("--hook");
    assert.deepEqual(filesUnder(s.home), [
      ".config/cmux/hooks/questions-stop.mjs", ".config/cmux/sidebars/agents.js", ".config/cmux/sidebars/questions.js",
    ]);
    assert.equal(readFileSync(s.hook, "utf8"), source("hooks/questions-stop.mjs"));
    assert.equal(statSync(s.hook).mode & 0o777, 0o644);
    assert.match(out, /"command": "node ~\/\.config\/cmux\/hooks\/questions-stop\.mjs", "timeout": 10/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("install refuses an unknown option before writing anything", () => {
  const s = sandbox();
  try {
    assert.throws(() => s.run("--hooks"), /usage/);
    assert.deepEqual(filesUnder(s.home), []);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("re-running an unchanged install makes no backup", () => {
  const s = sandbox();
  try {
    s.run();
    s.run();
    assert.deepEqual(readdirSync(s.sidebars).sort(), ["agents.js", "questions.js"]);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("a different existing agents.js is backed up before it is replaced", () => {
  const s = sandbox();
  try {
    mkdirSync(s.sidebars, { recursive: true });
    writeFileSync(join(s.sidebars, "agents.js"), "// mine\n");
    s.run();
    const files = readdirSync(s.sidebars).sort();
    assert.equal(files.length, 3);
    assert.match(files[1], /^agents\.js\.bak\.\d+$/);
    assert.equal(readFileSync(join(s.sidebars, files[1]), "utf8"), "// mine\n");
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("install refuses to run without cmux on PATH", () => {
  const s = sandbox();
  try {
    assert.throws(() => execFileSync("bash", [INSTALL], {
      env: { HOME: s.home, PATH: "/usr/bin:/bin" },
      stdio: "pipe",
    }));
    assert.deepEqual(filesUnder(s.home), []);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("install refuses to replace a symlinked questions.js, writes nothing and leaves its target alone", () => {
  const s = sandbox();
  try {
    mkdirSync(s.sidebars, { recursive: true });
    const target = join(s.root, "dotfiles-questions.js");
    writeFileSync(target, "// managed\n");
    symlinkSync(target, join(s.sidebars, "questions.js"));
    assert.throws(() => s.run(), /symlink/);
    assert.deepEqual(readdirSync(s.sidebars), ["questions.js"]);
    assert.ok(lstatSync(join(s.sidebars, "questions.js")).isSymbolicLink());
    assert.equal(readFileSync(target, "utf8"), "// managed\n");
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("install --hook refuses a symlinked hook before writing any sidebar", () => {
  const s = sandbox();
  try {
    mkdirSync(join(s.hook, ".."), { recursive: true });
    const target = join(s.root, "dotfiles-hook.mjs");
    writeFileSync(target, "// managed\n");
    symlinkSync(target, s.hook);
    assert.throws(() => s.run("--hook"), /symlink/);
    assert.deepEqual(filesUnder(s.home), [".config/cmux/hooks/questions-stop.mjs"]);
    assert.equal(readFileSync(target, "utf8"), "// managed\n");
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});
