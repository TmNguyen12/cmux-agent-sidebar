// Claude Code Stop hook: copies the reply that ended the turn into the cmux
// workspace description. cmux passes sidebars only the first 240 characters
// of the last message, but the whole description, so the sidebars can read a
// question at the end of a long reply. See "Full questions" in the README.
//
// A Stop hook that exits 2 keeps Claude from stopping, so every path exits 0.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const WHOLE_CHARS = 4600;
const HEAD_CHARS = 600;
// QUESTION_TAIL_CHARS in the sidebars: they read no further back than this.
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
      "workspace-action", "--action", "set-description", "--workspace", workspace, "--description", fit(reply),
    ], { stdio: "ignore", timeout: 5000 });
  }
} catch {}
