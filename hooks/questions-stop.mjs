// cmux passes sidebars only the first 240 characters of the last message, but
// the whole description, so the sidebars can read a question at the end of a
// long reply. The stamp line tells them the reply came after the last message,
// which cmux's own last message and agent status can miss.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const WHOLE_CHARS = 4600;
const HEAD_CHARS = 600;
const TAIL_CHARS = 4000;

function fit(reply) {
  if (reply.length <= WHOLE_CHARS) return reply;
  return reply.slice(0, HEAD_CHARS) + "\n…\n" + reply.slice(-TAIL_CHARS);
}

try {
  const workspace = process.env.CMUX_WORKSPACE_ID;
  const reply = JSON.parse(readFileSync(0, "utf8")).last_assistant_message;
  if (workspace && typeof reply === "string" && reply.trim()) {
    spawnSync("cmux", [
      "workspace-action", "--action", "set-description", "--workspace", workspace, "--description", fit(reply) + "\n<!-- stop " + Math.floor(Date.now() / 1000) + " -->",
    ], { stdio: "ignore", timeout: 5000 });
  }
} catch {}
