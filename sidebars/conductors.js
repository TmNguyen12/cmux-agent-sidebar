// conductors: each conductor session with the worker sessions it started, then
// every other session. Meant as the left pane, switched with agents.js.
//
// A conductor puts itself and its workers in one cmux workspace group, so the
// sidebar reads the link from the group, not from folders. Reads only cmux's
// own sidebar data (data.workspaces, data.clock). See docs/design.md.
//
//   cp sidebars/conductors.js ~/.config/cmux/sidebars/conductors.js
//   cmux sidebar select conductors

// ── model ────────────────────────────────────────────────────────────────────
// The status, question and kind rules, and the theme values in the view, are
// copied from agents.js, since sidebars can't share modules.

// Ended sessions stay visible briefly (a just-finished agent is still news).
const ENDED_VISIBLE_SECS = 15 * 60;

// cmux asks sidebars to cap long lists: a render over the runtime's budget is
// discarded and the last good one stays up, which would freeze stale statuses.
const MAX_ROWS = 200;

// Every status is a dot; color alone tells them apart. Catppuccin Mocha:
// Peach, Blue, Green, Overlay0.
const STATUS = {
  needs_input: { mark: "●", label: "waiting on you", color: "#fab387" },
  working: { mark: "●", label: "running", color: "#89b4fa" },
  idle: { mark: "●", label: "done", color: "#a6e3a1" },
  ended: { mark: "○", label: "ended", color: "#6c7086" },
};

function statusMeta(status) {
  if (Object.hasOwn(STATUS, status)) return STATUS[status];
  return { mark: "○", label: String(status), color: "#6c7086" };
}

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

// cmux gives the last message per workspace, not per agent, so it is read as
// the message of the workspace's most recently active agent. An older agent's
// question is lost once another agent in that workspace speaks.
function askingAgentId(w) {
  const agents = w.agents ?? [];
  if (agents.length === 0) return undefined;
  const latest = agents.reduce((x, y) => ((y.lastActivityAt ?? 0) > (x.lastActivityAt ?? 0) ? y : x));
  return latest.status === "idle" && asksQuestion(w.latestMessage) ? latest.id : undefined;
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

function visible(agent, epoch) {
  return agent.status !== "ended" || epoch - (agent.lastActivityAt ?? 0) <= ENDED_VISIBLE_SECS;
}

function segments(path) {
  return String(path ?? "").split("/").filter((p) => p.length > 0);
}

function normPath(path) {
  if (!path) return undefined;
  return String(path).replace(/\/+$/, "") || "/";
}

function worktreeOf(path) {
  const parts = segments(path);
  const i = parts.lastIndexOf("worktrees");
  const at = (repo, name) => ({
    root: "/" + parts.slice(0, name + 1).join("/"), repo: "/" + repo.join("/"),
    repoName: repo[repo.length - 1], name: parts[name],
  });
  if (i > 0 && parts[i - 1] === ".claude" && i < parts.length - 1) return at(parts.slice(0, i - 1), i + 1);
  if (i >= 0 && i < parts.length - 2) return at([...parts.slice(0, i), parts[i + 1]], i + 2);
  return undefined;
}

// Where a session works: "repo · worktree", or the folder name outside one.
function placeOf(dir) {
  const path = normPath(dir);
  if (!path) return "";
  const wt = worktreeOf(path);
  return wt ? wt.repoName + " · " + wt.name : segments(path).pop() ?? "/";
}

const STATUS_ORDER = ["needs_input", "working", "idle", "ended"];

function workspaceStatus(w, agents) {
  if (agents.length === 0) return undefined;
  if (askingAgentId(w) !== undefined) return "needs_input";
  return STATUS_ORDER.find((s) => agents.some((a) => a.status === s)) ?? agents[0].status;
}

// cmux 0.65.2's data.groups() is always empty, so a group's conductor is its
// first member in workspace order.
function buildRows(workspaces, epoch) {
  const sorted = workspaces
    .map((w, position) => ({ w, order: w.index ?? position }))
    .sort((a, b) => a.order - b.order);
  const groups = new Map();
  const others = [];
  for (const entry of sorted) {
    const id = entry.w.group;
    if (id === undefined || id === null) others.push(entry);
    else if (groups.has(id)) groups.get(id).push(entry);
    else groups.set(id, [entry]);
  }

  const row = ({ w, order }, nested) => {
    const agents = (w.agents ?? []).filter((a) => visible(a, epoch));
    const latest = agents.length
      ? agents.reduce((x, y) => ((y.lastActivityAt ?? 0) > (x.lastActivityAt ?? 0) ? y : x))
      : undefined;
    return {
      key: (nested ? "w:" : "c:") + w.id, kind: "workspace", wsId: w.id, title: w.title || "untitled",
      place: placeOf(latest?.directory ?? w.directory),
      shortcut: order < 9 ? "⌘" + (order + 1) : "", nested,
      status: workspaceStatus(w, agents),
      symbol: latest ? kindSymbol(latest.kind) : "", kindColor: kindColor(latest?.kind),
      since: latest?.lastActivityAt, selected: w.selected === true,
    };
  };

  const out = [];
  for (const [conductor, ...workers] of groups.values()) {
    out.push(row(conductor, false));
    for (const e of workers) out.push(row(e, true));
  }
  if (others.length) out.push({ key: "s:other", kind: "section", label: "Other sessions" });
  for (const e of others) out.push(row(e, true));
  if (out.length > MAX_ROWS) {
    return [...out.slice(0, MAX_ROWS), { key: "m:rows", kind: "more", text: "+" + (out.length - MAX_ROWS) + " more" }];
  }
  return out;
}

// ── view ─────────────────────────────────────────────────────────────────────
// One line per row, and only the time column keeps its natural width, so the
// sidebar can be dragged narrow without wrapping.

const MOCHA = {
  cardFill: "#11111bb3", // Crust 70%
  focusFill: "#11111b", // Crust
  hoverFill: "#11111b66", // Crust 40%
};
const CARD_RADIUS = 6;
// Every text size in the sidebar, so raising these scales it as a whole.
const FONT = { xs: 12, sm: 13, md: 14, lg: 15 };
const NO_AGENTS = { mark: "●", color: "#45475a" };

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

const rows = computed(() => buildRows(data.workspaces() ?? [], epochNow()));

const counts = computed(() => {
  const c = { working: 0, waiting: 0 };
  for (const r of rows()) {
    if (r.status === "working") c.working += 1;
    if (r.status === "needs_input") c.waiting += 1;
  }
  return c;
});

function headerRow() {
  return HStack({ spacing: 6 }, [
    Text("Conductors").font(FONT.lg).weight("semibold").lineLimit(1),
    Spacer(),
    Text(() => (counts().waiting > 0 ? "● " + counts().waiting : ""))
      .font(FONT.sm).monospaced().color(STATUS.needs_input.color).lineLimit(1).fixedSize(),
    Text(() => (counts().working > 0 ? "● " + counts().working : ""))
      .font(FONT.sm).monospaced().color(STATUS.working.color).lineLimit(1).fixedSize(),
  ]).paddingHorizontal(8);
}

function sectionRow(row) {
  return HStack({ spacing: 5 }, [
    Text(() => row().label).font(FONT.sm).weight("semibold").lineLimit(1).color("tertiary"),
    Spacer(),
  ])
    .paddingHorizontal(8).paddingVertical(3)
    .frame({ maxWidth: "infinity" });
}

// Each row is a card two lines tall, so it is an easy click target; the second
// line says where the session works.
function workspaceRow(row, nested) {
  const dot = () => (row().status === undefined ? NO_AGENTS : statusMeta(row().status));
  return VStack({ spacing: 5, alignment: "leading" }, [
    HStack({ spacing: 6 }, [
      Text(() => dot().mark).font(FONT.xs).color(() => dot().color).fixedSize(),
      Text(() => row().shortcut).font(FONT.md).monospaced().color("tertiary").lineLimit(1).fixedSize(),
      Text(() => row().symbol).font(FONT.md).weight("bold").color(() => row().kindColor).fixedSize(),
      Text(() => row().title)
        .font(FONT.md).weight(nested ? "medium" : "semibold")
        .lineLimit(1).truncation("tail")
        .color(() => (row().selected ? "primary" : "secondary")),
      Spacer(),
      Text(() => (row().since ? fmtAgo(epochNow() - row().since) : ""))
        .font(FONT.xs).monospaced().color("tertiary").lineLimit(1).fixedSize().layoutPriority(2),
    ]),
    Text(() => row().place).font(FONT.xs).color("tertiary").lineLimit(1).truncation("middle")
      .paddingLeading(18),
  ])
    .paddingLeading(nested ? 24 : 10).paddingTrailing(10).paddingVertical(10)
    .cornerRadius(CARD_RADIUS + 2)
    .background(() => (row().selected ? MOCHA.focusFill : MOCHA.cardFill))
    .hoverBackground(MOCHA.hoverFill)
    .cursor("pointer")
    .frame({ maxWidth: "infinity" })
    .onTap(() => cmux("workspace.select", { workspace_id: row().wsId }));
}

function moreRow(row) {
  return Text(() => row().text)
    .font(FONT.xs).color("tertiary").lineLimit(1)
    .paddingHorizontal(8).paddingVertical(2)
    .frame({ maxWidth: "infinity" });
}

const ROW_VIEWS = {
  section: sectionRow,
  workspace: (r) => workspaceRow(r, r().nested),
  more: moreRow,
};

sidebar(() =>
  VStack({ spacing: 6 }, [
    headerRow(),
    Divider(),
    ForEach({ items: rows, key: (r) => r.key }, (r) => ROW_VIEWS[r().kind](r)),
    Text(() => (rows().length === 0 ? "No workspaces yet." : ""))
      .font(FONT.sm).color("tertiary").paddingHorizontal(8),
    Spacer(),
  ]).paddingHorizontal(4).paddingVertical(8),
  { surface: "glass" },
);
