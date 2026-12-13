import { test } from "node:test";
import assert from "node:assert/strict";
import { types } from "node:util";
import vm from "node:vm";
import { loadSidebar, ws, agent, preview, stamped, LONG_ASK } from "./harness.mjs";

const sb = loadSidebar({ file: "questions.js" });

const fixture = [
  ws("w1", {
    title: "api", directory: "/r/api", latestMessage: "**Needs you:** pick  Postgres   or SQLite?",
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

test("a finished agent whose tab is unread is listed after the questions, with its reply's end", () => {
  const finished = (id, hasUnread, extra = {}) => ws(id, {
    latestMessage: "Pushed the branch.\nAll tests pass.", tabs: [{ id: "p" + id, hasUnread }],
    agents: [agent("a" + id, "idle", { lastActivityAt: 100, panelId: "p" + id })], ...extra,
  });
  const rows = sb.buildQuestions([
    finished("1", true),
    finished("2", false),
    finished("3", undefined),
    finished("4", true, { latestAt: 50, description: stamped("Fixed the build.", 60), agents: [agent("a4", "working", { lastActivityAt: 70, panelId: "p4" })] }),
    ...fixture.slice(0, 1),
  ]).map((r) => [r.key, r.done, r.question]);
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
    ["q:w1:a1", false, "pick Postgres or SQLite?"],
    ["q:4:a4", true, "Fixed the build."],
    ["q:1:a1", true, "Pushed the branch.\nAll tests pass."],
  ]);
});

test("buildQuestions is empty when nothing waits", () => {
  const done = ws("w1", { latestMessage: "Done.", agents: [agent("a1", "idle")] });
  assert.deepEqual(JSON.parse(JSON.stringify(sb.buildQuestions([ws("w0"), done]))), []);
});

test("with the Stop hook's full reply, a card shows the question and its options", () => {
  const marked = "Needs you: which table should the backfill use?\n\n" + LONG_ASK;
  const unsure = LONG_ASK.split("\n").slice(0, 13).join("\n") + "\nI could not find the caller.\n[confidence: 6/10 — inferred]";
  const asking = (id, reply) => ws(id, {
    latestMessage: preview(reply), latestAt: 1000, description: stamped(reply, 1000), agents: [agent(id, "idle")],
  });
  const questions = sb.buildQuestions([asking("w1", LONG_ASK), asking("w2", marked), asking("w3", unsure)])
    .map((r) => [r.wsId, r.question]);
  assert.deepEqual(JSON.parse(JSON.stringify(questions)), [
    ["w1", "Which approach do you want for the old rows?\n1. Backfill them in one migration\n2. Leave them and backfill on read"],
    ["w2", "which table should the backfill use?"],
    ["w3", "- Step 11 of the migration now runs in its own transaction.\n- Step 12 of the migration now runs in its own transaction.\nI could not find the caller."],
  ]);
});

test("a description without a stamp, or stamped more than 3s before the last message, is not the reply", () => {
  const handSet = ws("w1", {
    latestMessage: "Pushed the branch. All tests pass.", latestAt: 1000, description: LONG_ASK, agents: [agent("a1", "idle")],
  });
  const stale = ws("w2", {
    latestMessage: "Go with the first option.", latestAt: 1004, description: stamped(LONG_ASK, 1000), agents: [agent("a2", "idle")],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(sb.buildQuestions([handSet, stale]))), []);
});

test("a fresh stamp beats a last message cmux didn't update and an agent it still calls working", () => {
  const handBack = '<agent-message from="a560ee7cb756973d9"> [Subagent hand-back] The text below is the final report...';
  const questions = sb.buildQuestions([
    ws("w1", { latestMessage: handBack, latestAt: 1000, description: stamped(LONG_ASK, 1180), agents: [agent("a1", "working")] }),
    ws("w2", { latestMessage: "look at the drafts", latestAt: 1003, description: stamped(LONG_ASK, 1000), agents: [agent("a2", "working")] }),
    ws("w3", { latestMessage: "fix it", latestAt: 1000, description: stamped("Fixed.", 1100), agents: [agent("a3", "working")] }),
  ]).map((r) => [r.wsId, r.question]);
  const asked = "Which approach do you want for the old rows?\n1. Backfill them in one migration\n2. Leave them and backfill on read";
  assert.deepEqual(JSON.parse(JSON.stringify(questions)), [["w1", asked], ["w2", asked]]);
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

const SAME = [
  "MAX_ROWS", "QUESTION_PROSE_LINES", "QUESTION_MAX_LINES", "QUESTION_TAIL_CHARS", "ENDS_IN_QUESTION",
  "LIST_ITEM", "CONFIDENCE", "CONFIDENCE_ASKS_BELOW", "ASK_MARKER", "TRAILING_MARKDOWN", "asksQuestion",
  "STOP_STAMP", "STAMP_SLACK_SECONDS", "hookReply", "lastReply", "latestAgent", "askingAgentId", "KIND_SYMBOLS", "KIND_COLORS", "kindSymbol", "kindColor", "segments", "agentTitle", "shortcutKeys",
  "MOCHA.cardFill", "MOCHA.hoverFill", "CARD_RADIUS", "FONT", "fmtAgo", "epochNow", "focusAgent",
];
const COPIES = [...SAME.map((e) => [e, e]), ["WAITING_COLOR", "STATUS.needs_input.color"]];

test("questions.js copies of agents.js code match the originals", () => {
  const agents = loadSidebar();
  const show = (v) => (v && typeof v === "object" && !types.isRegExp(v) ? JSON.stringify(v) : String(v));
  for (const [mine, theirs] of COPIES) {
    assert.equal(show(vm.runInContext(mine, sb)), show(vm.runInContext(theirs, agents)), `${mine} drifted from agents.js`);
  }
});
