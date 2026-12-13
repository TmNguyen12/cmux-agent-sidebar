import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const HOOK = fileURLToPath(new URL("../hooks/questions-stop.mjs", import.meta.url));

function sandbox({ cmuxExit = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), "agents-hook-"));
  const bin = join(root, "bin");
  mkdirSync(bin);
  const log = join(root, "cmux.log");
  writeFileSync(join(bin, "cmux"), `#!${process.execPath}
require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");
process.stdout.write("OK\\n");
process.exit(${cmuxExit});
`);
  chmodSync(join(bin, "cmux"), 0o755);
  const run = (stdin, env = { CMUX_WORKSPACE_ID: "ws-1" }) =>
    spawnSync(process.execPath, [HOOK], { input: stdin, env: { PATH: `${bin}:/usr/bin:/bin`, ...env }, encoding: "utf8" });
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  return { root, run, calls };
}

const stop = (reply) => JSON.stringify({ hook_event_name: "Stop", last_assistant_message: reply });
const setDescription = (text) => [
  "workspace-action", "--action", "set-description", "--workspace", "ws-1", "--description", text + "\n<!-- stop T -->",
];
const STAMP = /\n<!-- stop (\d+) -->$/;
const unstamped = (calls) => calls.map((c) => c.map((arg) => arg.replace(STAMP, "\n<!-- stop T -->")));

test("the hook writes the reply into its workspace's description, stamped with the time", () => {
  const s = sandbox();
  try {
    const reply = "Both tests pass.\n\nShould I push the branch?\n1. Yes\n2. No";
    const before = Math.floor(Date.now() / 1000);
    const r = s.run(stop(reply));
    const after = Math.floor(Date.now() / 1000);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
    assert.deepEqual(unstamped(s.calls()), [setDescription(reply)]);
    const at = Number(STAMP.exec(s.calls()[0].at(-1))[1]);
    assert.ok(at >= before && at <= after, `stamp ${at} outside ${before}..${after}`);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("a reply over 4,600 characters keeps its first 600 and last 4,000", () => {
  const s = sandbox();
  try {
    const whole = "w".repeat(4600);
    const long = "h".repeat(600) + "m".repeat(1000) + "t".repeat(3999) + "?";
    s.run(stop(whole));
    s.run(stop(long));
    assert.deepEqual(unstamped(s.calls()), [
      setDescription(whole),
      setDescription("h".repeat(600) + "\n…\n" + "t".repeat(3999) + "?"),
    ]);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("the hook calls nothing outside cmux or without a reply", () => {
  const s = sandbox();
  try {
    for (const [stdin, env] of [
      [stop("Should I push?"), {}],
      [stop("  \n "), undefined],
      [JSON.stringify({ hook_event_name: "Stop" }), undefined],
    ]) {
      assert.equal(s.run(stdin, env).status, 0);
    }
    assert.deepEqual(s.calls(), []);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test("the hook never blocks the stop: bad input and a failing or missing cmux exit 0", () => {
  const failing = sandbox({ cmuxExit: 2 });
  try {
    assert.equal(failing.run("not json").status, 0);
    assert.equal(failing.run(stop("Should I push?")).status, 0);
    assert.equal(failing.calls().length, 1);
    const missing = spawnSync(process.execPath, [HOOK], {
      input: stop("Should I push?"), env: { PATH: "/nonexistent", CMUX_WORKSPACE_ID: "ws-1" },
    });
    assert.equal(missing.status, 0);
  } finally {
    rmSync(failing.root, { recursive: true, force: true });
  }
});
