# cmux-agent-sidebar design

createdAt: 2026-11-13 23:05 EST
lastUpdated: 2026-12-13 01:10 CST

## Intent

A cmux custom sidebar, used as the left pane in place of the workspace list,
that shows where each coding agent (Claude Code, Codex) is running and whether
it is running, waiting on you, or done. The sidebars add no hooks and no
background scripts, so they add no new code to every agent turn. One opt-in
hook for Claude Code and Codex is the exception ([Full replies](#full-replies)).

## Goals

- Read only cmux's built-in sidebar data (`data.workspaces()`, `data.clock()`).
  The sidebar runtime has no filesystem, network, timers or child processes.
- Groups per checkout or folder, under a repo header or one Folders header.
- One line per agent, telling two sessions of the same agent apart by title.
- Narrow-friendly: rows truncate instead of forcing a minimum width.
- Click a group to select its workspace; click an agent to focus its terminal.
- Show groups that have no agents, so this sidebar can replace the workspace list.
- Reach every workspace by click, including a second shell opened on a folder
  that already has a group.

## Non-goals

- Usage quotas (handled separately by ClaudeUsageBar).
- Drag-to-reorder, search.
- Sidebar width and auto-hide. cmux owns them: drag the edge to resize, bind
  `toggleSidebar` to hide.

## Anti-goals

- A sidebar that needs `~/.claude/settings.json` hooks, launchd jobs or a
  helper script outside the sidebar files. The questions hook is opt-in, and
  the sidebars work without it.
- In-sidebar text fields or extra cmux commands for renaming. Renames use
  cmux's own tab rename.

## Approaches considered

1. **Reactive JS sidebar (`.js`)**: chosen. Runs once, then binds to signals;
   keyed rows keep identity across the ~1s data refresh.
2. Interpreted Swift (`.swift`), as cmux-sentinel uses. Rebuilds the whole
   view every tick; no keyed identity.
3. Fork cmux's `panel-subagents` template. Organised by workspace, not
   repo/worktree, so most of it would be rewritten anyway.

Placement: the left pane (chosen) or a right-sidebar panel, which has a
`rightMaxWidth` cap. The user chose the left pane. The questions panel, a
second sidebar, goes in the right sidebar.

## How it works

### Groups

- An agent's folder is `agent.directory`, else its workspace's `directory`.
  A folder inside a workspace's folder belongs to that workspace's group,
  unless it is in a worktree inside it (`.claude/worktrees/<wt>`).
- Branch and dirty state come from the agent's hosting tab
  (`agent.panelId` → `workspace.tabs[k].id`), else the workspace.
- cmux updates a tab's branch and dirty state only at a shell prompt. An agent
  that moves into a worktree keeps the old ones, so worktree groups ignore both.
- Repo, by folder layout (`repoOf`), since the runtime can't run git:
  `<parent>/worktrees/<repo>/<wt>`, `<repo>/.claude/worktrees/<wt>` and
  `<parent>/<repo>` are one repo. A
  folder with a known branch is its own repo, unless it folds into a checkout
  or is named `_…` or `.…` (below). A folder with no known branch joins a repo
  only as that repo's main checkout.
- A checkout's subfolder reports the checkout's branch, so a workspace sitting
  in one joins the outermost open checkout that holds it on the same branch
  (`wsRoot`). It counts as a second workspace on the checkout's folder: it
  takes the row and its ⌘ key only while selected. The workspace itself never
  sets the row's branch or dirty state, but its agents' tabs can, as any
  agent's tab can for its group. The cost: a separate repo nested inside an
  open checkout on the same branch name folds in too, so a repo at `~` on
  `main` absorbs every repo under it on `main`.
- A worktree inside a checkout (`.claude/worktrees/<wt>`) never folds, since
  its reported branch can be the checkout's, stale from before an agent moved
  in.
- A `_` or `.` folder (`hiddenName`) is never a repo, so with no checkout to
  join it is a plain folder. The cost: a real repo named that way, such as
  `~/.dotfiles`, also shows as a plain folder.
- A worktree is `…/worktrees/<repo>/<wt>` or, where Claude Code's
  `EnterWorktree` puts it, `<repo>/.claude/worktrees/<wt>`, the first folder
  only (`worktreeOf`). Claude Code keeps an agent's `cd`, so its folder can be a
  subfolder; trimming keeps it in its worktree's group. A worktree named with
  a slash shows as its first folder.
- Label, by the first rule that applies:

  | Folder | Label | Icon |
  | --- | --- | --- |
  | `…/worktrees/<repo>/<wt>/…`, `<repo>/.claude/worktrees/<wt>/…` | `<wt>` under the `<repo>` header, no `✱` | branch |
  | Branch known, not named `_…` or `.…` | `<branch>` under the `<folder>` header | branch |
  | Main checkout of a repo, branch unknown | `<folder>` under its header | folder |
  | Otherwise | `<folder>` under the `Folders` header | folder |
  | Workspace with no folder | workspace title under the `Folders` header | folder |

- A repo shows its header even with one checkout, so adding a worktree doesn't
  reshape the list. Headers have no tap; each row under one selects its
  workspace. A thin divider sits between headers.
- Repos sort by name, ignoring case, and the `Folders` header comes last.
  Within a repo the main checkout comes first, then checkouts by name;
  folders sort by name. Workspace order would move rows: cmux's iMessage mode
  moves a workspace to the top on every prompt, and cmux moves a workspace's
  folder to its focused tab.
- Each group shows its workspace's ⌘1…⌘9 key, including a group that is only
  an agent's folder.
- Keys match cmux's: cmux draws a workspace group's first workspace as the
  group header and gives it no key, so the workspaces after it shift up one.
- Agents in a group keep workspace order, then tab order, then id. Status
  changes don't move rows; the dot and the header counts show status.

### Agent rows

One line: tab key, status mark, kind symbol, title, subagent count, time.

- **Kind symbol:** `✻` Claude in its clay color, `◆` Codex in the text color, else the kind's first letter.
- **Title:** the tab title (Claude Code's topic, or your rename); else the first
  prompt when the tab title is a path or the agent's name; else the folder.
- **Subagents:** `↳N` when N subagents are running.
- **Time:** live elapsed while running or waiting (`4m 05s`); `12m ago` when done.
- **Group key:** the workspace's `⌘N` sits left of the group name, away from the times.
- **Tab key:** `⌃N`, the agent's tab position in its workspace, when the workspace
  has more than one tab. The sidebar data has no split panes, so with splits the
  number can point at the wrong tab.

### Shell rows

A group row selects one workspace, the selected one on its folder or else the
first. A second workspace on that folder with no agents, such as a new plain
shell, would have no row of its own. So when a folder has more than one
workspace, each of them with no visible agents gets a shell row under the
folder's group, after the agent rows, in workspace order.

One line: the workspace's `⌘N`, a terminal icon, the workspace title (else
`shell`). No time. It shares the agent row's insets, so the key and title
columns line up. Clicking it selects that workspace.

- A folder's only workspace gets none; its group row stands for it.
- A workspace folded into a checkout (`wsRoot`) counts toward that checkout's
  folder. An agent whose own folder lands it in a group does not.
- A workspace whose agents have all ended and hidden counts as having none.
- A workspace with no folder already has its own group, so it gets none.
- Shell rows don't count toward the group's running, waiting or total counts.
- A workspace whose agents all sit in other folders gets none on its own
  folder. Its agent rows already reach it.

### Status

| cmux `agent.status` | Mark | Color |
| --- | --- | --- |
| `needs_input` | ● | Mocha Peach |
| `working` | ● | Mocha Blue |
| `idle` | ● | Mocha Green |
| `ended` | ○ | Mocha Overlay0; hidden 15 min after last activity |

Every status is a dot, told apart by color. This is a personal tool and the user chose color only.

### Questions

An agent that ends its turn on a question is `idle` to cmux. The sidebar shows
it as `needs_input` instead, and counts it as waiting. Its time still reads
`12m ago`: how long since it asked.

- The text comes from `workspace.latestMessage`, or the workspace description
  when the Stop hook wrote it ([Full replies](#full-replies)).
- cmux records an agent's reply as the last message only in iMessage mode
  (`app.iMessageMode`, off by default). With it off, `latestMessage` is the
  user's last prompt, and the checks below run on that instead. The README
  has the setting. Its cost: cmux moves a workspace to the top on each prompt
  and each reply, so ⌘N keys shift.
- cmux passes only the start of the message: 240 characters on cmux 0.65.2.
  A question usually sits at the end, so in a long reply it never arrives.
- The author's agents are told to start a reply that waits on an answer with
  `Needs you:`. The README has the instruction line.
- cmux gives one last message per workspace. It is read as the message of the
  workspace's most recently active agent (`askingAgentId`), and only while
  that agent is `idle`.
- The cost: with two agents in one workspace, the older one's question is lost
  once the other speaks.
- The dot returns to green when the agent's next message asks nothing.

`asksQuestion` checks the start of the message first:

| Start | Effect |
| --- | --- |
| `Needs you:` in any case, allowing markdown before it and around the colon | A question |

For a reply short enough to arrive whole, it then reads back from the end:

| Line | Effect |
| --- | --- |
| Ends in `?`, allowing closing markdown, quotes or brackets | A question |
| `[confidence: N/10 …]` with N under 7 | A question; the author's agents must stop and ask below 7 |
| `[confidence: N/10 …]` with N of 7 or more | Skipped; text before it on the same line is still checked |
| A bullet or numbered item | Checked for `?`, then skipped |
| Any other line | Checked for `?`; the third such line ends the search |

- Options usually sit under their question, so list lines don't use up the
  three prose lines.
- The search covers at most the last 40 lines and 4,000 characters. cmux's cut
  is well under both; they hold the render budget if cmux passes more.
- A closing offer such as "Want me to also do X?" counts. It is a decision
  waiting on you.
- Without the Stop hook, a long reply with no marker is missed, whatever it
  ends on.
- A short ask with no question mark, such as "say so and I'll do it", is
  missed.
- The marker depends on the agent following its instructions.

### Look

Header `Agents` with live running and waiting counts. Each group with its agent
and shell rows forms a card; the selected workspace's card is raised with a
lighter fill, a hairline outline and rounded corners (the runtime has no
shadow). Highlight
colors sink into Catppuccin Mocha Crust (70% card fill, full for focus, 40%
hover) with a 25% Lavender outline, kept in one `MOCHA` table in the sidebar
file.

The author's terminal background is Crust too (`background = #11111b` in the
Ghostty config), and cmux's `matchTerminalBackground` paints the sidebar to
match. On that background the card fill disappears and the Lavender outline
alone marks the selected card. That is intended: on a Base background the
fill shows again. Inside it, the
agent whose terminal has focus gets a faint fill. Group rows show the key, label
and a `✱` when dirty. At most 200 rows, then "+N more".

### Questions panel

`sidebars/questions.js` is a second sidebar, meant for the right sidebar
(`cmux right-sidebar set custom questions`). It lists every agent waiting on
you, so you don't scan the agents sidebar for orange dots.

- `buildQuestions` returns one row per waiting agent, keyed
  `q:<workspace>:<agent>`.
- The agent `askingAgentId` picks gets a row. `questionText` picks its
  question from `lastReply`:

  | Reply | Card shows |
  | --- | --- |
  | Starts with `Needs you:` | That line, without the marker |
  | A line in the last 40 ends in `?` | The last such line through the end, so options come along |
  | Otherwise, a score under 7 | The last 3 lines |

  Confidence lines are dropped and whitespace inside a line collapses. cmux
  collapses `latestMessage` to one line, so without the hook the card shows
  that line, as before.
- An agent cmux reports as `needs_input` gets a row too. cmux gives no text
  for a permission prompt or question dialog, so the row says "Waiting in its
  terminal". The workspace's last message predates the prompt, so it isn't
  shown.
- An agent is `idle` or `needs_input`, never both, so it gets one row.
- A finished agent that asks nothing gets a `done` row while cmux marks its
  tab unread (`hasUnread === true`). It must be the workspace's latest agent
  with a fresh stamped reply or `idle` status. The card shows the reply's last
  3 lines in a green card after the questions. Opening the tab clears the
  flag and the row.
  - A tab with no flag gets no row, so a finished agent you may have seen
    doesn't fill the panel.
- Rows sort questions first, then `done` rows. Each group sorts oldest first
  by `sinceEpoch`, else `lastActivityAt` (a `done` row uses
  `lastActivityAt`), then by key. It works as a queue. A new row lands at the
  bottom of its group and moves no other row.
- A card shows the kind symbol, title (the agent row's rule), age, `⌘N`,
  workspace title, and the question wrapped to 8 lines. A click selects the
  workspace and focuses the agent's terminal.
- At most 200 rows. The header shows the question count in Peach and the
  `done` count in Green.
- Sidebars can't import each other, so `questions.js` copies the question
  rules, `lastReply`, `agentTitle`, `shortcutKeys`, the kind symbols, `fmtAgo`, `focusAgent` and the style
  constants from `agents.js`. `tests/questions.test.mjs` fails when a copy
  drifts.

### Full replies

cmux passes a sidebar only the first 240 characters of the last message, but
the workspace description whole (checked up to 2,860 characters with
newlines). The opt-in Stop hook, `hooks/questions-stop.mjs`, uses the
description to carry the whole reply.

- Claude Code and Codex give a Stop hook `last_assistant_message`. The hook
  writes it with `cmux workspace-action --action set-description` for
  `CMUX_WORKSPACE_ID`, with no shell.
- A reply over 4,600 characters keeps its first 600 and last 4,000. 4,000 is
  `QUESTION_TAIL_CHARS`, the most the question rules read.
- The hook writes on every stop. Only a Codex tool clears the description
  ([Codex approvals](#codex-approvals)).
- It exits 0 on every path, so bad input or a failed cmux call never shows
  a hook error in Claude.
- The hook ends the description with a stamp line, `<!-- stop <epoch
  seconds> -->`, the time the turn ended.
- `hookReply` returns the description without its stamp line while the stamp
  is no more than 3 seconds older than the workspace's `latestAt`, the time
  of its last message. The 3 seconds cover cmux recording the reply a moment
  after the hook's stamp.
- A fresh stamp means the agent replied after your last message, so the
  sidebars trust it over cmux. On cmux 0.65.2, after some turns, cmux keeps
  your prompt or a subagent hand-back as the last message, and still calls
  the agent `working`, while Claude has stopped.
  - The reply decides the question, whatever the agent's status.
  - The agents sidebar shows that agent idle in place of `working`.
- A description with no stamp or an older one is ignored: one you set, one
  from before your last prompt, or one from a turn you interrupted. The Stop
  hook doesn't fire on an interrupt. Then cmux's last message and status
  decide, as without the hook.
- `askingAgentId` reads `lastReply` in both sidebars, so the agents sidebar
  turns orange on the same replies the panel lists.
- The costs: the hook overwrites a description you set by hand. A prompt sent
  within 3 seconds of the reply leaves the agent shown idle until it next
  stops.

### Codex approvals

cmux reports Codex as `working` while it waits for you to approve a command,
so the sidebars can't tell it is waiting. The same hook carries the approval
in the description.

- The hook picks its action from a table keyed by `hook_event_name`: set the
  description, clear it, or do nothing. An event not in the table does
  nothing.
- `PermissionRequest` sets ``Needs you: approve `<command>` ``, with the stop
  stamp. The command comes from `tool_input.command`, a string or an argv
  array, with whitespace collapsed and cut at 200 characters. Without one,
  the card names `tool_name`.
- The sidebars already read a freshly stamped description that starts with
  `Needs you:` as a question, so they need no change.
- `PostToolUse` runs `cmux workspace-action --action clear-description`. The
  approved tool has run, so the card goes. A denied tool never runs, and the
  next `Stop` overwrites the card.
- The hook prints nothing. Codex reads hook stdout as an approval decision,
  and empty means none.
- Claude's own permission prompts already reach cmux as `needs_input`, so the
  README's Claude entry has only `Stop`.
- The cost: with Codex, every tool call clears the description, including one
  you set by hand.

## Left to the builder

Exact colors, spacing and empty-state copy.
