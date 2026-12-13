# Security

createdAt: 2026-11-13 23:55 EST
lastUpdated: 2026-12-13 01:10 CST

This project exists partly for security reasons. The sidebars show agent state in cmux without adding anything that runs on every agent turn. The one exception is the [opt-in questions hook](#the-opt-in-questions-hook), which runs only if you add it to your Claude Code or Codex settings. This page records what was considered and why the design is what it is.

## Summary

| Question | Answer |
|---|---|
| Runs on every prompt or tool call? | No for the sidebars, which use no Claude Code or Codex hooks. The opt-in [questions hook](#the-opt-in-questions-hook) runs only if you add it: each time the agent stops, and with Codex also on each approval prompt and after each tool call. |
| Background jobs? | No. No launchd agents, cron or daemons. |
| Network access? | No. The sidebar runtime has none, and neither the installer nor the questions hook makes requests. |
| Reads credentials or tokens? | No. |
| Writes files? | The installer writes only inside `~/.config/cmux/sidebars/`, plus `~/.config/cmux/hooks/` with `--hook`. The sidebars and the hook write nothing. |
| macOS permissions needed? | None. Not Screen Recording, Accessibility or Full Disk Access. |
| Dependencies? | None, at runtime or for tests. |

## Why not cmux-sentinel

We reviewed [cmux-sentinel](https://github.com/oliver-kriska/cmux-sentinel) (commit `1082b45`) before writing this. It is well written and we found nothing malicious. The concerns were about its shape:

- **Hook on every event.** Its bridge script runs on every prompt and tool call in every Claude session.
- **Unpinned updates.** Install and update run `curl … | bash` from the `main` branch of a single-maintainer repo. A compromised account would reach every hook on the next update.
- **Token-reading poller.** A launchd job reads the Claude OAuth token every 5 minutes for usage meters.
- **Socket automation mode.** Auto-refresh needs cmux's `socketControlMode: "automation"`, which lets any local process drive cmux.

This sidebar keeps the agent view and drops all four. Usage quotas are left to a separate tool.

## Where agent state comes from

- cmux tracks agent sessions itself. The `claude` and `codex` commands in a cmux terminal resolve to cmux's shims (`~/.cmuxterm/cmux-cli-shims/`), which run cmux's bundled wrapper.
- cmux exposes the result to sidebars as `workspaces[].agents[]`.
- So this sidebar adds no new trust. If you use cmux, you already run that wrapper.

## What the sidebars can do

There are two sidebars, `sidebars/agents.js` and `sidebars/questions.js`. Each is one file, run by cmux's JavaScript sidebar runtime. Everything below holds for both.

- **Contained by cmux's JS runtime.** No filesystem, network, timers or child processes, and a watchdog stops runaway code. This is a JavaScript context inside the cmux app (in-process by default), not an OS sandbox.
- **Receives** the full workspace object cmux passes to every sidebar, including prompts, last messages, transcript paths and PR links.
- **Displays** workspace titles, folders, branches, dirty state, and each agent's kind, status, times, tab title or first prompt, and running subagent count.
- **Reads the start of each workspace's last agent message**, as much as cmux passes, to tell whether it asks a question. In `agents.js` the text only picks the dot's color. `questions.js` shows it as plain text. Neither stores it or passes it to a cmux command.
- **Reads the workspace description** the same way, in place of the last message, when the opt-in questions hook's stamp in it is no older than that message. The hook writes it.
- **Actions:** only `workspace.select` and `surface.focus`, and only from a click on a row. `tests/view.test.mjs` and `tests/questions.test.mjs` check that:
  - loading and rendering make no cmux calls;
  - every click handler calls only those two commands;
  - the source names no other cmux command and no `openURL`, `clipboard`, `TextField`, `fetch` or `log`.
- **Clicks are bound to IDs.** A row's click uses the workspace or terminal ID, never a title, branch or prompt, so odd text can't redirect a click.
- **No text fields and no clipboard.** It can't capture keystrokes or swap your clipboard.
- **Capped lists.** At most 200 rows each. cmux drops a render that goes over its budget and keeps the last one, which would freeze stale statuses on screen.

## What the installer does

`install.sh` is about 65 lines. Read it before running it.

- Writes `~/.config/cmux/sidebars/agents.js` and `questions.js`, creating the folder if needed.
- Backs up a different existing copy of either first, such as `agents.js.bak.<time>`.
- Refuses to replace either file when it is a symlink, so a dotfiles manager's link isn't silently broken. It checks both before writing anything.
- With `--hook`, also writes `~/.config/cmux/hooks/questions-stop.mjs`, with the same backup and symlink checks, and prints the settings entry to add.
- Runs exactly two cmux commands: `cmux sidebar validate agents` and `cmux sidebar validate questions`.
- No `sudo`, no network, no changes to `~/.claude` or `~/.codex`. You add the hook to your settings yourself.
- `tests/install.test.mjs` runs it in a throwaway folder (home, working folder and temp) and fails on any other file, symlink or cmux command.

## The opt-in questions hook

`hooks/questions-stop.mjs` is about 50 lines of Node with no dependencies. Read it before adding it.

- **Off by default.** It runs only if you add its `Stop` entry to `~/.claude/settings.json`, or its entries to Codex's `hooks.json`.
- **Runs when the agent stops.** Claude Code starts it once at the end of each turn, never on a prompt or tool call.
- **With Codex, also runs on tool calls.** Codex starts it on each approval prompt and after each tool runs. Other events do nothing.
- **Reads** the hook input on stdin, for `hook_event_name`, `last_assistant_message`, `tool_name` and `tool_input`, and `CMUX_WORKSPACE_ID`. Outside a cmux terminal it does nothing.
- **Runs one command per event:** `cmux workspace-action --action set-description` or `--action clear-description` for its own workspace, with the text as one argument and no shell.
- **Stores nothing else.** No network and no files. The reply lives only in cmux's workspace description.
- **Can't block the agent or answer for it.** It prints nothing, so Codex never reads an approval decision from it. It exits 0 on every path, including bad input and a failed cmux call.
- `tests/hook.test.mjs` runs it with a stub cmux and checks each of these paths.

## Decisions

- **Reactive JS over interpreted Swift.** Same sandbox either way. JS was chosen for performance, not security.
- **Default in-process renderer.** cmux offers an out-of-process renderer (`"customSidebars": { "renderer": "remote" }`) for sidebars you don't trust. This one is small and yours, so in-process keeps hover and keyboard behavior. Switch to remote if you install a modified copy you haven't read.
- **No quotas.** Quotas need a token and a network call outside the sandbox. That is the one piece we chose not to own here.
- **No auto-update.** You update by pulling and rerunning the installer. Nothing fetches code on its own.

## Known exposure

- **Titles render as plain text.** Branch names, folder names, tab titles and prompts go through cmux's `Text`. Checked by hand on cmux 0.65.2: a tab titled `**bold** [link](https://example.com)` showed literally, with no bold and no link.
- **Prompts on screen.** An agent's title is its first prompt. It shows in the sidebar, so it is visible when you share your screen. The questions panel also shows the start of an agent's last reply.
- **Replies in descriptions.** With the questions hook, each reply, up to 4,600 characters, becomes the workspace description. With Codex, so does each command waiting for approval, up to 200 characters. It shows wherever cmux shows descriptions, and it replaces a description you set by hand. With Codex, each tool call clears it.
- **cmux itself.** The wrapper and sidebar runtime are cmux's code, out of scope here. A bug in the runtime's sandbox would affect every custom sidebar.

## Development-time note

While building this, the coding agent tried to screenshot the sidebar to check the render. That needed Screen Recording for cmux, which was not granted. Nothing at runtime needs it. Don't grant cmux Screen Recording or Accessibility for this sidebar. Check the render by looking, or take a screenshot yourself.

## Reporting a problem

Open an issue on this repository. For something sensitive, contact the maintainer directly instead of filing a public issue.
