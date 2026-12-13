// cmux passes sidebars only the first 240 characters of the last message, but
// the whole description, so the sidebars can read a question at the end of a
// long reply. The stamp line tells them the reply came after the last message,
// which cmux's own last message and agent status can miss. cmux reports Codex
// as working while it waits for an approval, so the approval goes there too.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const WHOLE_CHARS = 4600;
const HEAD_CHARS = 600;
const TAIL_CHARS = 4000;
const COMMAND_CHARS = 200;

function fit(reply) {
  if (reply.length <= WHOLE_CHARS) return reply;
  return reply.slice(0, HEAD_CHARS) + "\n…\n" + reply.slice(-TAIL_CHARS);
}

function oneLine(text) {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= COMMAND_CHARS ? line : line.slice(0, COMMAND_CHARS) + "…";
}

function approval(tool, input) {
  const command = Array.isArray(input?.command) ? input.command.join(" ") : input?.command;
  if (typeof command === "string" && command.trim()) return "`" + oneLine(command) + "`";
  return typeof tool === "string" && tool.trim() ? oneLine(tool) : "a tool";
}

function setDescription(text) {
  return ["set-description", "--description", text + "\n<!-- stop " + Math.floor(Date.now() / 1000) + " -->"];
}

const ACTIONS = new Map([
  ["Stop", ({ last_assistant_message: reply }) =>
    typeof reply === "string" && reply.trim() ? setDescription(fit(reply)) : null],
  ["PermissionRequest", ({ tool_name, tool_input }) =>
    setDescription("Needs you: approve " + approval(tool_name, tool_input))],
  ["PostToolUse", () => ["clear-description"]],
]);

try {
  const workspace = process.env.CMUX_WORKSPACE_ID;
  const event = JSON.parse(readFileSync(0, "utf8"));
  const [action, ...args] = (workspace && ACTIONS.get(event.hook_event_name)?.(event)) || [];
  if (action) {
    spawnSync("cmux", [
      "workspace-action", "--action", action, "--workspace", workspace, ...args,
    ], { stdio: "ignore", timeout: 5000 });
  }
} catch {}
