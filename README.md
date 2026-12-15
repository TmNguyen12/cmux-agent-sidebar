# cmux-agent-sidebar

A [cmux](https://github.com/manaflow-ai/cmux) sidebar that shows each coding agent, where it runs, and whether it's running, waiting on you or done. Use it as your left pane in place of the workspace list.

<img src="assets/sidebar.png" alt="The agents sidebar: agents grouped under the acme-api and web-dashboard repos, one row per checkout, with plain folders under Folders" width="290">

- One line per agent: status dot, `✻` Claude or `◆` Codex, title, time. `↳2` counts running subagents.
- Dots: blue running, orange waiting on you, green done, gray ○ ended.
- An agent waiting on your answer shows orange, not green, when its reply starts with `Needs you:`. See [Flag a question](#flag-a-question).
- A second workspace on a folder, such as a new plain shell, gets a shell row under the folder while it has no agents.
- Click a row to switch to its workspace. Click an agent to jump to its terminal.
- A second sidebar, the [Questions panel](#questions-panel), lists every agent waiting on you in cmux's right sidebar.
- The sidebars use no hooks, background jobs or network access. An optional hook for Claude Code and Codex, [Full questions](#full-questions), is separate. See [SECURITY.md](SECURITY.md).

## Install

You need cmux with Custom Sidebars on (the default, under **Settings → Custom Sidebars**). Start agents from a cmux terminal; cmux tracks them through its own `claude`/`codex` wrapper.

**From this repo:**

```sh
./install.sh
cmux sidebar select agents
```

The installer installs both sidebars. Expect `1 valid, 0 invalid.` once for each.

| Result | What to do |
|---|---|
| `backed up your existing …` | Your old copy is saved next to it, such as `agents.js.bak.<time>`. |
| `cmux is not on PATH` | Install cmux, open it once, then rerun. |
| `invalid` | Stop and keep the output. |

To check it, start `claude` or `codex` in a cmux workspace and send a prompt. A blue ● appears under its folder and turns green when it finishes.

To update, pull and rerun `./install.sh`. cmux reloads the file.

## How it groups

Each agent goes under its tab's folder. Checkouts of one git repo share a header; everything else goes under `FOLDERS`.

| Folder | Shown as |
|---|---|
| `<parent>/<repo>` | `branch`, under `REPO` |
| `<parent>/worktrees/<repo>/<folder>/…` | `folder`, under `REPO` |
| `<repo>/.claude/worktrees/<folder>/…` (Claude Code's `EnterWorktree`) | `folder`, under `REPO` |
| Any other folder | folder name, under `FOLDERS` |
| Workspace with no folder | workspace name, under `FOLDERS` |

- The sidebar can't run git, so it finds repos by that folder layout. A worktree kept elsewhere gets its own header.
- A worktree is named by its first folder, not its branch, so name worktree folders after their branch. An agent in a subfolder stays in its worktree's group.
- A workspace in a repo's subfolder joins that checkout's row when another workspace is open on the checkout, on the same branch. It takes the row and its `⌘N` only while selected. A separate repo nested inside an open checkout on the same branch joins it too.
- A `_` or `.` folder (`_claude`, `.dotfiles`) never counts as a repo, even a real one. With no checkout to join, it goes under `FOLDERS`.
- `✱` means uncommitted changes. Worktree rows never show it: cmux only updates branch and `✱` at a shell prompt, so they go stale once an agent moves.
- `⌘N` selects the row's workspace. `⌃N` on an agent is its tab, shown when the workspace has more than one.
- The first workspace of a cmux workspace group has no `⌘N`, because cmux draws it as the group header.
- Rows don't move when you switch tabs or an agent changes status. Repos and their checkouts sort by name, main checkout first, so cmux's iMessage mode moving a workspace to the top doesn't move its rows; agents follow tab order.
- cmux moves a workspace to the top when it gets a notification. To keep `⌘N` fixed, set `"app": { "reorderOnNotification": false }` in `~/.config/cmux/cmux.json` and run `cmux reload-config`.

Best results: one workspace per worktree, with agents started inside it.

```sh
cmux new-workspace --cwd <parent>/worktrees/<repo>/<branch>
```

## Follow an agent into a worktree

Optional, Claude Code only. Use it if your agents create worktrees mid-conversation.

cmux learns a tab's folder from the shell prompt (OSC 7). A running agent prints no prompt, so cmux keeps the folder it started in. You need a Claude Code [`statusLine`](https://code.claude.com/docs/en/statusline) script and `jq`.

**1. Add to `~/.claude/CLAUDE.md`:**

```md
- After creating a git worktree for a task, switch the session into it with the EnterWorktree tool (pass the worktree as `path`). Don't work in it with `git -C` or absolute paths from the original folder.
```

`cd` and `git -C` don't move the session; `EnterWorktree` does.

**2. Add to your status line script, after it reads its input into `$input`:**

```sh
# report the session folder to the terminal (OSC 7), so cmux follows a
# session into a worktree; the shell only reports it at a prompt. This script
# has no controlling tty, so write to the nearest ancestor's terminal.
cwd=$(echo "$input" | jq -r '.workspace.current_dir // .cwd // ""')
if [ -n "$cwd" ]; then
  pid=$PPID
  for _ in 1 2 3 4; do
    t=$(ps -o tty= -p "$pid" 2>/dev/null | tr -d ' ')
    case "$t" in
      ""|"??") pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' '); [ -n "$pid" ] || break ;;
      *) { printf '\033]7;file://%s%s\033\\' "$(hostname)" "$cwd" > "/dev/$t"; } 2>/dev/null; break ;;
    esac
  done
fi
```

It writes one escape code to the agent's own tab. It lives in your Claude Code config, not this sidebar.

**3. Check:** ask Claude to enter an existing worktree. Within a few seconds the status line shows the worktree and the agent moves to that row in the sidebar.

| Result | What to do |
|---|---|
| Status line shows the old folder | Claude didn't use `EnterWorktree`. Ask it to, and check step 1. |
| Status line moved, sidebar didn't | Check that `statusLine` runs the script you edited, then look for the worktree in `cmux current --json \| grep '"cwd"'`. |

Codex has no equivalent; start it inside the worktree.

## Flag a question

Optional. An agent that ends its turn on a question is done to cmux, so it shows green.

**Turn on cmux's iMessage mode.** cmux records an agent's reply only in this mode. With it off, the sidebar sees your own last prompt instead. In `~/.config/cmux/cmux.json`:

```json
"app": {
  "iMessageMode": true
}
```

Then run `cmux reload-config`. The cost: cmux moves a workspace to the top of the list on each prompt and each reply, so its ⌘N key changes.

cmux passes a sidebar only the first 240 characters of an agent's last message. A question usually sits at the end, where the sidebar can't see it. Have the agent put it first, or install the [Full questions](#full-questions) hook.

**Add to your agent instructions** (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`):

```md
- When a reply ends your turn on a question or a decision for me, start it with `Needs you: <the question in one line>`. Leave the marker off when nothing waits on me.
```

- A reply that starts with `Needs you:` shows orange until the agent's next message.
- A reply short enough to arrive whole also shows orange when it ends on a question mark. With the [Full questions](#full-questions) hook, so does a long reply.
- Agents already running keep their old instructions until you restart them.

## Questions panel

A right-sidebar panel that lists every agent waiting on you, with its question. Use it beside the agents sidebar.

```sh
./install.sh
cmux right-sidebar set custom questions
```

- One card per agent: `✻` or `◆`, title, how long it has waited, `⌘N` and workspace, then the question in up to 8 lines.
- Oldest first, so a new question doesn't move the cards above it.
- Click a card to jump to the agent's terminal.
- An agent whose reply asks, by the rules in [Flag a question](#flag-a-question), shows its question:
  - A reply that starts with `Needs you:` shows that line without the marker.
  - Any other reply shows its last question and the lines under it, such as a list of options.
- An agent cmux itself reports as waiting, such as at a permission prompt, shows "Waiting in its terminal". cmux gives no text for these.
- cmux reports Codex as running while it waits for an approval. With the [Full questions](#full-questions) hook, that approval gets a card too.
- A finished agent whose tab you haven't opened since gets a green card after the questions, with the last lines of its reply. Opening the tab clears it.
- The header counts questions in orange and finished, unseen agents in green.
- Without the [Full questions](#full-questions) hook, the question is a preview. cmux passes only the first 240 characters of a reply, so read the rest in the terminal.
- cmux 0.65.2 shows no tab for a custom panel. After you click **Files** or another right-sidebar tab, run `cmux right-sidebar set custom questions` to get back.

Optional. To get back with `⌘⌥Q` or from the command palette, **add to `~/.config/cmux/cmux.json`,** then run `cmux reload-config`:

```jsonc
"actions": {
  "show-questions": {
    "type": "command",
    "title": "Show Questions Panel",
    "keywords": ["questions", "right sidebar"],
    "palette": true,
    "shortcut": "cmd+opt+q",
    "target": "newTabInCurrentPane",
    "command": "cmux right-sidebar set custom questions --no-focus; exit"
  }
}
```

The command runs in a new tab, which closes once it's done.

Optional, Claude Code only. To answer several questions in one visit, **add to `~/.claude/CLAUDE.md`:**

```md
- When you have more than one question for me, ask them all at once with AskUserQuestion (up to 4), not one per turn.
```

This is untested with cmux's `needs_input` status. If cmux doesn't report the AskUserQuestion dialog as waiting, no card shows for it.

### Full questions

Optional. Works with Claude Code and Codex.

cmux passes a sidebar only the first 240 characters of a reply, but the whole workspace description. A Stop hook copies each reply into the description when the agent stops, so the sidebars can read the end of a long reply.

- A long reply that ends on a question shows orange, with no `Needs you:` marker.
- Its card shows the question and the options under it.
- The hook writes on every stop, whether or not the reply asks.
- A reply over 4,600 characters keeps its first 600 and last 4,000.
- The hook stamps the reply with the time the agent stopped. The sidebars read the description only while that stamp is no older than the workspace's last message. A description from an earlier turn, or one you set, is ignored.
- A freshly stamped reply also wins when cmux misses the stop, keeping your prompt as the last message and the agent blue.

With Codex, the same hook also shows approval prompts:

- When Codex asks to run a command, the description becomes `` Needs you: approve `<command>` ``, stamped, so it shows as a question card.
- The command shows on one line, cut at 200 characters. A tool with no command shows its name, such as `Needs you: approve apply_patch`.
- The card goes once the approved tool runs. A denied tool never runs, so the next reply replaces the card.
- Only Codex gets approval cards. Claude's own prompts already reach cmux as waiting.

**1. Install the hook:**

```sh
./install.sh --hook
```

It installs both sidebars and `~/.config/cmux/hooks/questions-stop.mjs`, then prints the Claude Code settings entry below. It doesn't edit your settings.

**2. Add the hook to each agent you use.**

For Claude Code, add this entry to `"hooks"` in `~/.claude/settings.json`:

```json
"Stop": [
  { "hooks": [{ "type": "command", "command": "node ~/.config/cmux/hooks/questions-stop.mjs", "timeout": 10 }] }
]
```

For Codex, add these entries to `$CODEX_HOME/hooks.json` (`~/.codex/hooks.json` by default):

```json
{
  "hooks": {
    "Stop": [
      { "hooks": [{ "type": "command", "command": "node ~/.config/cmux/hooks/questions-stop.mjs", "timeout": 10 }] }
    ],
    "PermissionRequest": [
      { "hooks": [{ "type": "command", "command": "node ~/.config/cmux/hooks/questions-stop.mjs", "timeout": 10 }] }
    ],
    "PostToolUse": [
      { "hooks": [{ "type": "command", "command": "node ~/.config/cmux/hooks/questions-stop.mjs", "timeout": 10 }] }
    ]
  }
}
```

- Codex runs these alongside the hooks cmux adds with `-c`. They don't replace cmux's own.
- The hook prints nothing, so Codex never reads an approve or deny from it. You still answer the prompt in the terminal.

If a running session doesn't pick it up, restart that session.

**3. Check:** in a cmux workspace, ask the agent for a long answer that ends on a question with options. When it stops, its card shows the question and the options. In Codex, also ask for a command that needs your approval. Its card shows the command until you approve it and it runs. If no card shows:

- Check that iMessage mode is on, as in [Flag a question](#flag-a-question).
- Run `/hooks` in Claude and look for the Stop entry.
- Run `node --version` in that terminal. The hook needs Node on the PATH that the agent passes to hooks.

**The cost.** The hook replaces the workspace description on every stop.

- The agent's next stop in a workspace overwrites a description you set there by hand.
- With Codex, a description you set by hand goes as soon as Codex runs a tool. The hook clears the description after each tool runs.
- The reply text, and each command waiting for approval, shows wherever cmux shows workspace descriptions.

**Remove it.** Delete the `Stop` entry from `~/.claude/settings.json` and the three entries from `$CODEX_HOME/hooks.json`, then delete the hook file:

```sh
rm ~/.config/cmux/hooks/questions-stop.mjs
```

A description the hook already wrote stays until you clear it in that workspace:

```sh
cmux workspace-action --action clear-description
```

## Tips

- **Rename an agent:** press ⌘R in its tab, or `cmux rename-tab --surface <surface> "<name>"` (`cmux tree` lists surfaces). An untitled tab shows the agent's first prompt.
- **Width:** drag the sidebar's edge. Rows truncate instead of wrapping.
- **Hide:** bind cmux's `toggleSidebar` shortcut. cmux has no auto-hide.

## Known limits

- **Background subagents drop out of `↳N` early.** cmux marks a subagent done when the call that started it returns.
- **Tab keys assume no split panes.** cmux numbers tabs per pane, but the sidebar sees one list, so `⌃N` can be wrong with splits.
- **Two workspaces on one folder share a group row.** Clicking it opens the selected one, else the first. Reach the other through its agent rows, or its shell row when it has no agents.
- **No grouping by edited files.** That would need hooks.
- **A question in a long reply needs the marker or the hook.** Without `Needs you:` at the start or the [Full questions](#full-questions) hook, it stays green. A short ask with no question mark stays green either way. The rules are in [docs/design.md](docs/design.md#questions).
- **Question flags need iMessage mode.** With it off, cmux's last message is your own prompt, so a session shows orange when your prompt ends on a question mark and never when the agent asks.
- **Question flags are untested with Codex.**
- **One question per workspace.** cmux gives one last message per workspace, so with two agents in one workspace only the most recent can show a question.

## Development

```sh
npm test
```

- No dependencies. Node 22+ built-in test runner.
- `tests/harness.mjs` loads a sidebar file with cmux's API stubbed. The stubs can't prove the real render, so run `./install.sh` and look after a change.
- Design and status colors: [docs/design.md](docs/design.md).

## License

[MIT](LICENSE)
