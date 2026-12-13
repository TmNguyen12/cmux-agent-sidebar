# cmux-agent-sidebar

A [cmux](https://github.com/manaflow-ai/cmux) sidebar that shows each coding agent, where it runs, and whether it's running, waiting on you or done. Use it as your left pane in place of the workspace list.

<img src="assets/sidebar.png" alt="The agents sidebar: agents grouped under the acme-api and web-dashboard repos, one row per checkout, with plain folders under Folders" width="290">

- One line per agent: status dot, `✻` Claude or `◆` Codex, title, time. `↳2` counts running subagents.
- Dots: blue running, orange waiting on you, green done, gray ○ ended.
- An agent waiting on your answer shows orange, not green, when its reply starts with `Needs you:`. See [Flag a question](#flag-a-question).
- A second workspace on a folder, such as a new plain shell, gets a shell row under the folder while it has no agents.
- Click a row to switch to its workspace. Click an agent to jump to its terminal.
- A second sidebar, [Conductors](#conductors-sidebar), lists each conductor session with the workers it started.
- No hooks, background jobs or network access. See [SECURITY.md](SECURITY.md).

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
| `backed up your existing …` | Your old file is saved next to it as `<name>.js.bak.<time>`. |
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

cmux passes a sidebar only the first 240 characters of an agent's last message. A question usually sits at the end, where the sidebar can't see it. Have the agent put it first.

**Add to your agent instructions** (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`):

```md
- When a reply ends your turn on a question or a decision for me, start it with `Needs you: <the question in one line>`. Leave the marker off when nothing waits on me.
```

- A reply that starts with `Needs you:` shows orange until the agent's next message.
- A reply short enough to arrive whole also shows orange when it ends on a question mark.
- Agents already running keep their old instructions until you restart them.

## Conductors sidebar

A conductor is a Claude session that starts worker sessions, each in its own cmux workspace. It puts itself and its workers in one cmux workspace group. This sidebar shows those groups, one row per workspace.

```sh
cmux sidebar select conductors
```

```sh
cmux sidebar select agents
```

- Each group shows its conductor first, with its workers nested under it in workspace order.
- Each group has its own accent color. The conductor's card is outlined in it, and each worker has a bar in it.
- Click the chevron on a conductor to hide its workers. A hidden group shows how many workers it holds and how many wait or run. A sidebar reload shows them again.
- Every workspace outside a group goes under `Other sessions`, not indented.
- A row is a card two lines tall, so it is easy to click.
  - The first line shows the status dot, `⌘N`, `✻` or `◆`, the workspace title and how long ago an agent in it was last active. A conductor has no `⌘N`, because cmux draws it as the group header.
  - The second line shows where the session works: `repo · worktree`, or the folder name outside a worktree.
- The dot follows the agent rows' rules: orange if any agent waits on you or the last reply asks, blue if any runs, else green, or gray ○ when all its agents have ended. A workspace with no agents gets a dim dot.
- The header counts are workspaces waiting and running.
- Click a row to switch to its workspace.
- The conductor is the group's first workspace in the workspace list. cmux 0.65.2 doesn't pass the group itself to sidebars, so the sidebar can't ask which workspace started it.
- Folders and worktrees play no part. Use the agents sidebar for those.

## Tips

- **Rename an agent:** press ⌘R in its tab, or `cmux rename-tab --surface <surface> "<name>"` (`cmux tree` lists surfaces). An untitled tab shows the agent's first prompt.
- **Width:** drag the sidebar's edge. Rows truncate instead of wrapping.
- **Hide:** bind cmux's `toggleSidebar` shortcut. cmux has no auto-hide.

## Known limits

- **Background subagents drop out of `↳N` early.** cmux marks a subagent done when the call that started it returns.
- **Tab keys assume no split panes.** cmux numbers tabs per pane, but the sidebar sees one list, so `⌃N` can be wrong with splits.
- **Two workspaces on one folder share a group row.** Clicking it opens the selected one, else the first. Reach the other through its agent rows, or its shell row when it has no agents.
- **No grouping by edited files.** That would need hooks.
- **A question in a long reply needs the marker.** Without `Needs you:` at the start it stays green, and so does a short ask with no question mark. The rules are in [docs/design.md](docs/design.md#questions).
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
