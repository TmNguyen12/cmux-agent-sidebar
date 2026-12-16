// Sidebars can't share modules, so everything from MAX_ROWS to shortcutKeys is
// copied from agents.js, and tests/questions.test.mjs fails when a copy drifts.

// cmux asks sidebars to cap long lists: a render over the runtime's budget is
// discarded and the last good one stays up, which would freeze stale statuses.
const MAX_ROWS = 200;

// An agent that ends its turn on a question is idle to cmux, yet it is waiting
// on you. In a reply short enough to arrive whole, the question sits near the
// end, often above a list of options, so list lines are read without using up
// the prose lines.
const QUESTION_PROSE_LINES = 3;
const QUESTION_MAX_LINES = 40;
// Only the end of a long message is read, to stay inside the render budget.
const QUESTION_TAIL_CHARS = 4000;
// A line ending in a question mark, allowing closing markdown, quotes or brackets.
const ENDS_IN_QUESTION = /[?？][\s*_`"')\]”’]*$/;
// A bullet (- * + •) or a numbered item (1. or 1)).
const LIST_ITEM = /^(?:[-*+•]|\d+[.)])\s/;
// The author's agents close a reply with "[confidence: N/10 …]" and must stop
// and ask below 7, so a low score counts as a question with no question mark.
const CONFIDENCE = /\[confidence:\s*(\d+(?:\.\d+)?)\s*\/\s*10\b/i;
const CONFIDENCE_ASKS_BELOW = 7;
// cmux passes only the start of the last message, 240 characters, so the
// end of a long reply never arrives. The author's agents start a reply that
// waits on an answer with "Needs you:", allowing markdown around it.
const ASK_MARKER = /^[\s*_`#>]*needs you[*_`]*:/i;
const TRAILING_MARKDOWN = /[\s*_`]+$/;

function asksQuestion(message) {
  const text = String(message ?? "");
  if (ASK_MARKER.test(text)) return true;
  const lines = text.slice(-QUESTION_TAIL_CHARS)
    .split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  const stop = Math.max(0, lines.length - QUESTION_MAX_LINES);
  let prose = 0;
  for (let i = lines.length - 1; i >= stop; i--) {
    let line = lines[i];
    const score = CONFIDENCE.exec(line);
    if (score) {
      if (Number(score[1]) < CONFIDENCE_ASKS_BELOW) return true;
      // A short reply can arrive as one line, with the score after the question.
      line = line.slice(0, score.index).replace(TRAILING_MARKDOWN, "");
      if (line.length === 0) continue;
    }
    if (ENDS_IN_QUESTION.test(line)) return true;
    if (!LIST_ITEM.test(line) && ++prose >= QUESTION_PROSE_LINES) return false;
  }
  return false;
}

const STOP_STAMP = /\n<!-- stop (\d+) -->$/;
const STAMP_SLACK_SECONDS = 3;

// The Stop hook stamps the reply it writes into the description. A stamp no
// older than the workspace's last message means the agent replied last, even
// when cmux kept an earlier message or still calls the agent working.
function hookReply(w) {
  const description = String(w.description ?? "");
  const stamp = STOP_STAMP.exec(description);
  if (!stamp || Number(stamp[1]) + STAMP_SLACK_SECONDS < (w.latestAt ?? 0)) return undefined;
  return description.slice(0, stamp.index);
}

function lastReply(w) {
  return hookReply(w) ?? w.latestMessage;
}

// cmux gives the last message per workspace, not per agent, so it is read as
// the message of the workspace's most recently active agent. An older agent's
// question is lost once another agent in that workspace speaks.
function latestAgent(w) {
  const agents = w.agents ?? [];
  if (agents.length === 0) return undefined;
  return agents.reduce((x, y) => ((y.lastActivityAt ?? 0) > (x.lastActivityAt ?? 0) ? y : x));
}

function askingAgentId(w) {
  const latest = latestAgent(w);
  if (!latest) return undefined;
  const ended = hookReply(w) !== undefined || latest.status === "idle";
  return ended && asksQuestion(lastReply(w)) ? latest.id : undefined;
}

const KIND_SYMBOLS = { claude: "✻", codex: "◆" };
// Claude in its clay brand color; Codex in the plain text color.
const KIND_COLORS = { claude: "#D97757", codex: "primary" };

function kindSymbol(kind) {
  if (Object.hasOwn(KIND_SYMBOLS, kind)) return KIND_SYMBOLS[kind];
  return kind ? String(kind)[0].toUpperCase() : "?";
}

function kindColor(kind) {
  return Object.hasOwn(KIND_COLORS, kind) ? KIND_COLORS[kind] : "secondary";
}

function segments(path) {
  return String(path ?? "").split("/").filter((p) => p.length > 0);
}

// Claude Code names its terminal tab after the conversation, and a tab you
// rename in cmux keeps your name, so the tab title tells sessions apart. A tab
// still titled with a path or the agent's own name says nothing; use the first
// prompt instead.
function agentTitle(agent, tab, dir) {
  const t = String(tab?.title ?? "").trim();
  const generic = !t || t.startsWith("/") || t.startsWith("~")
    || [agent.kind, agent.name].some((n) => n && t.toLowerCase() === String(n).toLowerCase());
  if (!generic) return t;
  return agent.title || segments(dir).pop() || agent.name || "agent";
}

// cmux numbers ⌘1…⌘9 over sidebar rows in workspace order, but a group's
// anchor is drawn as the group header and gets no number. cmux 0.65.2's
// data.groups() is always empty, so a group's anchor is its first member.
function shortcutKeys(workspaces) {
  const anchored = new Set();
  const keys = new Map();
  workspaces
    .map((w, position) => ({ w, order: w.index ?? position }))
    .sort((a, b) => a.order - b.order)
    .forEach(({ w, order }) => {
      if (w.group !== undefined && w.group !== null && !anchored.has(w.group)) {
        anchored.add(w.group);
        return;
      }
      const n = order - anchored.size;
      keys.set(order, n < 9 ? "⌘" + (n + 1) : "");
    });
  return keys;
}

// cmux reports a permission prompt or a question dialog as needs_input but
// passes none of its text. The workspace's last message predates the prompt,
// so it is not shown for these.
const NATIVE_QUESTION = "Waiting in its terminal";

function questionText(reply) {
  const text = String(reply ?? "");
  const flat = (l) => l.replace(/\s+/g, " ").trim();
  if (ASK_MARKER.test(text)) return flat(text.replace(ASK_MARKER, "").replace(/^[\s*_`]+/, "").split("\n")[0]);
  const bare = (l) => {
    const score = CONFIDENCE.exec(l);
    return score ? l.slice(0, score.index).replace(TRAILING_MARKDOWN, "") : l;
  };
  const lines = text.slice(-QUESTION_TAIL_CHARS).split("\n").map(flat)
    .filter((l) => l.length > 0).slice(-QUESTION_MAX_LINES).filter((l) => bare(l).length > 0);
  const asked = lines.findLastIndex((l) => ENDS_IN_QUESTION.test(bare(l)));
  return (asked >= 0 ? lines.slice(asked) : lines.slice(-QUESTION_PROSE_LINES)).join("\n");
}

function buildQuestions(workspaces) {
  const keys = shortcutKeys(workspaces);
  const out = [];
  workspaces.forEach((w, position) => {
    const order = w.index ?? position;
    const asking = askingAgentId(w);
    const latest = latestAgent(w);
    const ended = latest && (hookReply(w) !== undefined || latest.status === "idle") ? latest.id : undefined;
    for (const a of w.agents ?? []) {
      const tab = (w.tabs ?? []).find((t) => t.id === a.panelId);
      // A finished agent whose tab you haven't opened since is listed too,
      // after the questions, so its reply isn't missed.
      const done = a.id === ended && a.id !== asking && a.status !== "needs_input" && tab?.hasUnread === true;
      if (a.id !== asking && a.status !== "needs_input" && !done) continue;
      out.push({
        key: "q:" + w.id + ":" + a.id, wsId: w.id, agent: a,
        title: agentTitle(a, tab, a.directory ?? w.directory),
        workspace: w.title ?? "",
        shortcut: keys.get(order) ?? "",
        question: a.id === asking || done ? questionText(lastReply(w)) : NATIVE_QUESTION,
        since: done ? a.lastActivityAt : a.sinceEpoch ?? a.lastActivityAt,
        native: a.id !== asking && !done,
        done,
      });
    }
  });
  const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  out.sort((x, y) => (x.done - y.done) || (x.since - y.since) || byKey(x.key, y.key));
  return out.slice(0, MAX_ROWS);
}

const MOCHA = {
  cardFill: "#11111bb3",
  hoverFill: "#11111b66",
};
const WAITING_COLOR = "#fab387";
const DONE_COLOR = "#a6e3a1";
const CARD_RADIUS = 6;
const FONT = { xs: 12, sm: 13, md: 14, lg: 15 };

function fmtAgo(secs) {
  const s = Math.max(0, Math.floor(secs));
  if (s < 60) return s + "s";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h";
  return Math.floor(h / 24) + "d";
}

const epochNow = () => data.clock()?.epoch ?? 0;

function focusAgent(row) {
  cmux("workspace.select", { workspace_id: row.wsId });
  if (row.agent.surfaceId) cmux("surface.focus", { surface_id: row.agent.surfaceId, workspace_id: row.wsId });
}

const rows = computed(() => buildQuestions(data.workspaces() ?? []));

const countLabel = (n) => (n > 0 ? "● " + n : "");

function headerRow() {
  return HStack({ spacing: 6 }, [
    Text("Questions").font(FONT.lg).weight("semibold").lineLimit(1),
    Spacer(),
    Text(() => countLabel(rows().filter((r) => !r.done).length))
      .font(FONT.sm).monospaced().color(WAITING_COLOR).lineLimit(1).fixedSize(),
    Text(() => countLabel(rows().filter((r) => r.done).length))
      .font(FONT.sm).monospaced().color(DONE_COLOR).lineLimit(1).fixedSize(),
  ]).paddingHorizontal(8);
}

function questionCard(row) {
  return VStack({ spacing: 2, alignment: "leading" }, [
    HStack({ spacing: 5 }, [
      Text("●").font(FONT.xs).color(() => (row().done ? DONE_COLOR : WAITING_COLOR)).fixedSize(),
      Text(() => kindSymbol(row().agent.kind))
        .font(FONT.md).weight("bold").color(() => kindColor(row().agent.kind)).fixedSize(),
      Text(() => row().title).font(FONT.sm).weight("semibold").lineLimit(1).truncation("tail"),
      Spacer(),
      Text(() => (row().since ? fmtAgo(epochNow() - row().since) + " ago" : ""))
        .font(FONT.xs).monospaced().color("tertiary").lineLimit(1).fixedSize().layoutPriority(2),
    ]),
    HStack({ spacing: 5 }, [
      Text(() => row().shortcut).font(FONT.xs).monospaced().color("tertiary").lineLimit(1).fixedSize(),
      Text(() => row().workspace).font(FONT.xs).color("tertiary").lineLimit(1).truncation("tail"),
      Spacer(),
    ]),
    Text(() => row().question)
      .font(FONT.sm).lineLimit(8).truncation("tail")
      .color(() => (row().native ? "tertiary" : row().done ? "secondary" : "primary")),
  ])
    .padding(6)
    .cornerRadius(CARD_RADIUS)
    .background(MOCHA.cardFill)
    .hoverBackground(MOCHA.hoverFill)
    .cursor("pointer")
    .frame({ maxWidth: "infinity" })
    .onTap(() => focusAgent(row()));
}

sidebar(() =>
  VStack({ spacing: 4 }, [
    headerRow(),
    Divider(),
    ForEach({ items: rows, key: (r) => r.key }, (r) => questionCard(r)),
    Text(() => (rows().length === 0 ? "Nothing is waiting on you." : ""))
      .font(FONT.sm).color("tertiary").paddingHorizontal(8),
    Spacer(),
  ]).paddingHorizontal(4).paddingVertical(8),
  { surface: "glass" },
);
