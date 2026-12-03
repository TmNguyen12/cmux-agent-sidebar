import { test } from "node:test";
import assert from "node:assert/strict";
import { types } from "node:util";
import vm from "node:vm";
import { loadSidebar, ws, agent } from "./harness.mjs";

const sb = loadSidebar({ file: "questions.js" });

// An agent asking in its message, two cmux reports as needs_input (one whose
// workspace message also asks, one past ⌘9), and a workspace whose latest
// agent ended on a marker beside a working one.
const fixture = [
  ws("w1", {
    title: "api", directory: "/r/api", latestMessage: "**Needs you:** pick\n  Postgres   or SQLite?",
    tabs: [{ id: "p1", title: "db choice" }],
    agents: [agent("a1", "idle", { lastActivityAt: 900, surfaceId: "s1", panelId: "p1" })],
  }),
  ws("w2", {
    title: "web", latestMessage: "Needs you: an older question?",
    agents: [agent("a2", "needs_input", { sinceEpoch: 800, lastActivityAt: 950, title: "fix login" })],
  }),
  ws("w3", {
    latestMessage: "Needs you: which one?",
    agents: [agent("a3", "working"), agent("a4", "ended", { lastActivityAt: 990 })],
  }),
  ws("w4", { index: 12, agents: [agent("a5", "needs_input", { sinceEpoch: 800, kind: "codex", name: "Codex" })] }),
];

test("buildQuestions lists each waiting agent once, oldest first, with its question", () => {
  const rows = sb.buildQuestions(fixture).map(({ key, wsId, title, workspace, shortcut, question, since, native }) =>
    ({ key, wsId, title, workspace, shortcut, question, since, native }));
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
    {
      key: "q:w2:a2", wsId: "w2", title: "fix login", workspace: "web", shortcut: "⌘2",
      question: "Waiting in its terminal", since: 800, native: true,
    },
    {
      key: "q:w4:a5", wsId: "w4", title: "Codex", workspace: "w4", shortcut: "",
      question: "Waiting in its terminal", since: 800, native: true,
    },
    {
      key: "q:w1:a1", wsId: "w1", title: "db choice", workspace: "api", shortcut: "⌘1",
      question: "pick Postgres or SQLite?", since: 900, native: false,
    },
  ]);
});

test("buildQuestions is empty when nothing waits", () => {
  const done = ws("w1", { latestMessage: "Done.", agents: [agent("a1", "idle")] });
  assert.deepEqual(JSON.parse(JSON.stringify(sb.buildQuestions([ws("w0"), done]))), []);
});

test("render builds the list and the empty state without throwing", () => {
  for (const workspaces of [fixture, []]) {
    const ctx = loadSidebar({ file: "questions.js", workspaces, epoch: 1000 });
    assert.doesNotThrow(() => ctx.__render());
  }
});

test("loading and rendering make no cmux calls without a click", () => {
  const ctx = loadSidebar({ file: "questions.js", workspaces: fixture, epoch: 1000 });
  ctx.__render();
  assert.equal(ctx.__cmuxCalls.length, 0);
  assert.equal(ctx.__taps.length, 3);
});

test("tapping a question selects its workspace and focuses the agent's terminal", () => {
  const ctx = loadSidebar({ file: "questions.js", workspaces: fixture, epoch: 1000 });
  ctx.__render();
  for (const tap of ctx.__taps) tap();
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.__cmuxCalls)), [
    { method: "workspace.select", params: { workspace_id: "w2" } },
    { method: "workspace.select", params: { workspace_id: "w4" } },
    { method: "workspace.select", params: { workspace_id: "w1" } },
    { method: "surface.focus", params: { surface_id: "s1", workspace_id: "w1" } },
  ]);
});

// Sidebars can't share modules, so questions.js copies these from agents.js.
// Each is an expression in questions.js and its counterpart in agents.js.
const SAME = [
  "MAX_ROWS", "QUESTION_PROSE_LINES", "QUESTION_MAX_LINES", "QUESTION_TAIL_CHARS", "ENDS_IN_QUESTION",
  "LIST_ITEM", "CONFIDENCE", "CONFIDENCE_ASKS_BELOW", "ASK_MARKER", "TRAILING_MARKDOWN", "asksQuestion",
  "askingAgentId", "KIND_SYMBOLS", "KIND_COLORS", "kindSymbol", "kindColor", "segments", "agentTitle",
  "MOCHA.cardFill", "MOCHA.hoverFill", "CARD_RADIUS", "FONT", "fmtAgo", "epochNow", "focusAgent",
];
const COPIES = [...SAME.map((e) => [e, e]), ["WAITING_COLOR", "STATUS.needs_input.color"]];

test("questions.js copies of agents.js code match the originals", () => {
  const agents = loadSidebar();
  // A function compares by its source, an object by its JSON.
  const show = (v) => (v && typeof v === "object" && !types.isRegExp(v) ? JSON.stringify(v) : String(v));
  for (const [mine, theirs] of COPIES) {
    assert.equal(show(vm.runInContext(mine, sb)), show(vm.runInContext(theirs, agents)), `${mine} drifted from agents.js`);
  }
});
