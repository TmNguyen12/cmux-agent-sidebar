import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { types } from "node:util";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { loadSidebar, ws, agent } from "./harness.mjs";

const SOURCE = readFileSync(fileURLToPath(new URL("../sidebars/conductors.js", import.meta.url)), "utf8");
const EPOCH = 1000;
const sb = loadSidebar({ file: "conductors.js" });
const host = (v) => JSON.parse(JSON.stringify(v));
const rows = (workspaces, epoch = EPOCH) => host(sb.buildRows(workspaces, epoch));
const keys = (workspaces) => rows(workspaces).map((r) => r.key);
const row = (r, key) => r.find((x) => x.key === key);

const listedOutOfIndexOrder = [
  ws("solo", { title: "HUMAN SIGN OFF", index: 4, agents: [agent("a5", "idle", { lastActivityAt: 100 })] }),
  ws("w4", { title: "LUM-303 tndev design", index: 3, group: "g1", agents: [agent("a4", "working", { lastActivityAt: 969 })] }),
  ws("c", { title: "conductor BETA TESTING", index: 2, group: "g1", selected: true, agents: [agent("a3", "idle", { lastActivityAt: 956 })] }),
  ws("other", { title: "Cmux right sidebar", index: 0, agents: [agent("a1", "working", { lastActivityAt: 0 })] }),
  ws("w5", { title: "LUM-123 therapy app", index: 5, group: "g1", agents: [agent("a6", "needs_input", { kind: "codex", lastActivityAt: 820 })] }),
];

test("a group's members nest under its first member by index, and ungrouped ones go under Other sessions", () => {
  assert.deepEqual(keys(listedOutOfIndexOrder), ["c:c", "w:w4", "w:w5", "s:other", "o:other", "o:solo"]);
  const r = rows(listedOutOfIndexOrder);
  assert.deepEqual(r.map((x) => x.title ?? x.label), [
    "conductor BETA TESTING", "LUM-303 tndev design", "LUM-123 therapy app",
    "Other sessions", "Cmux right sidebar", "HUMAN SIGN OFF",
  ]);
  assert.deepEqual(r.map((x) => x.role), ["conductor", "worker", "worker", undefined, "solo", "solo"]);
});

test("a workspace row carries its shortcut, latest agent's kind, activity time and selection", () => {
  const r = rows(listedOutOfIndexOrder);
  assert.deepEqual(row(r, "c:c"), {
    key: "c:c", kind: "workspace", role: "conductor", accent: "#cba6f7", wsId: "c", title: "conductor BETA TESTING",
    place: "", shortcut: "", status: "idle", symbol: "✻", kindColor: "#D97757", since: 956, selected: true,
    groupId: "g1", workers: 2, collapsed: false,
  });
  assert.equal(row(r, "w:w5").symbol, "◆");
  assert.equal(row(r, "w:w5").kindColor, "primary");
});

test("a row's place is repo and worktree, or the folder name, from its latest agent's folder first", () => {
  const place = (extra) => rows([ws("w", extra)]).find((x) => x.kind === "workspace").place;
  const repo = "/Users/me/code/bluebird-platform";
  assert.equal(place({ directory: repo }), "bluebird-platform");
  assert.equal(place({ directory: repo + "/.claude/worktrees/lum-123-therapy-app/" }), "bluebird-platform · lum-123-therapy-app");
  assert.equal(place({ directory: "/Users/me/code/worktrees/bluebird-platform/psr-1/src" }), "bluebird-platform · psr-1");
  assert.equal(place({
    directory: repo,
    agents: [agent("old", "idle", { lastActivityAt: 10, directory: "/x/old" }),
      agent("new", "idle", { lastActivityAt: 900, directory: repo + "/.claude/worktrees/lum-9" })],
  }), "bluebird-platform · lum-9");
  assert.equal(place({ directory: "/" }), "/");
});

test("groups order by their conductor's index, and each group's rows share the next accent", () => {
  const r = rows([
    ws("b2", { index: 1, group: "b" }),
    ws("a2", { index: 3, group: "a" }),
    ws("a1", { index: 2, group: "a" }),
    ws("b1", { index: 0, group: "b" }),
  ]);
  assert.deepEqual(r.map((x) => x.key), ["c:b1", "w:b2", "c:a1", "w:a2"]);
  assert.deepEqual(r.map((x) => x.accent), ["#cba6f7", "#cba6f7", "#94e2d5", "#94e2d5"]);
});

test("collapsing a group hides its workers, shows their waiting and running counts, and keeps the header counts", () => {
  const ctx = loadSidebar({ file: "conductors.js", workspaces: listedOutOfIndexOrder, epoch: EPOCH });
  const live = (expr) => host(vm.runInContext(expr, ctx));
  const before = live("counts()");
  ctx.toggleGroup("g1");
  const r = live("rows()");
  assert.deepEqual(r.map((x) => x.key), ["c:c", "s:other", "o:other", "o:solo"]);
  assert.deepEqual([r[0].collapsed, r[0].hiddenWaiting, r[0].hiddenWorking], [true, 1, 1]);
  assert.deepEqual(live("counts()"), before);
  ctx.toggleGroup("g1");
  assert.deepEqual(live("rows()").map((x) => x.key), keys(listedOutOfIndexOrder));
});

test("a group whose only member is its conductor still shows, and no header without ungrouped sessions", () => {
  assert.deepEqual(keys([ws("c", { index: 0, group: "g" })]), ["c:c"]);
});

test("the ⌘ shortcut shows only for the first nine workspaces", () => {
  const r = rows([ws("w8", { index: 8 }), ws("w9", { index: 9 }), ws("w12", { index: 12 })]);
  assert.deepEqual(r.filter((x) => x.kind === "workspace").map((x) => x.shortcut), ["⌘9", "", ""]);
});

test("a workspace's status: waiting beats running beats done, and no agents is none", () => {
  const status = (agents, extra = {}) => rows([ws("w", { agents, ...extra })]).find((x) => x.kind === "workspace").status;
  assert.equal(status([agent("a", "idle"), agent("b", "working"), agent("c", "needs_input")]), "needs_input");
  assert.equal(status([agent("a", "idle"), agent("b", "working")]), "working");
  assert.equal(status([agent("a", "idle"), agent("b", "ended", { lastActivityAt: 990 })]), "idle");
  assert.equal(status([agent("a", "working", { lastActivityAt: 900 }), agent("b", "idle", { lastActivityAt: 950 })],
    { latestMessage: "Needs you: which table?" }), "needs_input");
  assert.equal(status([]), undefined);
  assert.equal(status([agent("a", "ended", { lastActivityAt: 0 })]), undefined);
});

test("render builds every row kind and the empty state without throwing", () => {
  const capped = Array.from({ length: 250 }, (_, i) => ws("w" + i, { index: i }));
  for (const workspaces of [listedOutOfIndexOrder, [], capped]) {
    const ctx = loadSidebar({ file: "conductors.js", workspaces, epoch: EPOCH });
    assert.doesNotThrow(() => ctx.__render());
  }
});

test("rendering makes no cmux calls, and tapping a row only selects its workspace", () => {
  const ctx = loadSidebar({ file: "conductors.js", workspaces: listedOutOfIndexOrder, epoch: EPOCH });
  ctx.__render();
  assert.equal(ctx.__cmuxCalls.length, 0);
  for (const tap of ctx.__taps) tap();
  assert.deepEqual(host(ctx.__cmuxCalls).map((c) => [c.method, c.params.workspace_id]), [
    ["workspace.select", "c"], ["workspace.select", "w4"], ["workspace.select", "w5"],
    ["workspace.select", "other"], ["workspace.select", "solo"],
  ]);
});

test("the source names only workspace.select and no risky APIs", () => {
  const verbs = [...SOURCE.matchAll(/cmux\(\s*["']([^"']+)["']/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(verbs)], ["workspace.select"]);
  assert.equal(SOURCE.match(/cmux\(/g).length, verbs.length, "cmux() called with a non-literal verb");
  for (const api of ["openURL", "clipboard", "TextField", "fetch(", "log("]) {
    assert.ok(!SOURCE.includes(api), `sidebar must not use ${api}`);
  }
});

const SAME = [
  "ENDED_VISIBLE_SECS", "MAX_ROWS", "STATUS", "statusMeta", "QUESTION_PROSE_LINES", "QUESTION_MAX_LINES",
  "QUESTION_TAIL_CHARS", "ENDS_IN_QUESTION", "LIST_ITEM", "CONFIDENCE", "CONFIDENCE_ASKS_BELOW", "ASK_MARKER",
  "TRAILING_MARKDOWN", "asksQuestion", "askingAgentId", "KIND_SYMBOLS", "KIND_COLORS", "kindSymbol", "kindColor",
  "visible", "shortcutKeys", "segments", "normPath", "worktreeOf", "MOCHA.cardFill", "MOCHA.focusFill", "MOCHA.hoverFill", "CARD_RADIUS", "FONT", "fmtAgo", "epochNow", "moreRow",
];

test("conductors.js copies of agents.js code match the originals", () => {
  const agents = loadSidebar();
  const show = (v) => (v && typeof v === "object" && !types.isRegExp(v) ? JSON.stringify(v) : String(v));
  for (const name of SAME) {
    assert.equal(show(vm.runInContext(name, sb)), show(vm.runInContext(name, agents)), `${name} drifted from agents.js`);
  }
});
