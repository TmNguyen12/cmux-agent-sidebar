// Loads a sidebar file the way cmux does (one script, no modules) inside a
// node:vm context with the cmux runtime globals stubbed. Top-level `function`
// declarations become context properties, so tests call the model directly.
//
// The view stubs evaluate every binding they are handed (functions, also inside
// arrays and props objects) and expand ForEach over its items, so a render runs
// every row builder and binding once against the fixture data. Tap handlers are
// RECORDED, not run: `__taps` holds them, so tests can prove that load and
// render make no cmux calls and then fire each tap on purpose.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const VIEWS = [
  "VStack", "HStack", "ZStack", "LazyVStack", "Group", "Text", "Image",
  "Button", "Spacer", "Divider", "Circle", "Capsule", "Rectangle",
  "RoundedRectangle", "ProgressView",
];

export function loadSidebar({ file = "agents.js", workspaces = [], epoch = 0, time = "00:00:00" } = {}) {
  const source = readFileSync(fileURLToPath(new URL("../sidebars/" + file, import.meta.url)), "utf8");
  const cmuxCalls = [];
  const taps = [];
  const HANDLERS = new Set(["onTap", "onTapGesture", "contextMenu"]);

  const exercise = (args) => {
    for (const a of args) {
      if (typeof a === "function") a();
      else if (Array.isArray(a)) exercise(a);
      else if (a && typeof a === "object") exercise(Object.values(a));
    }
  };

  const view = () => {
    const node = new Proxy({}, {
      get: (_, prop) => (...args) => {
        if (HANDLERS.has(prop)) taps.push(...args.filter((a) => typeof a === "function"));
        else exercise(args);
        return node;
      },
    });
    return node;
  };

  const ctx = {
    console,
    data: {
      workspaces: () => workspaces,
      clock: () => ({ epoch, time }),
    },
    signal: (v) => {
      let cur = v;
      return [() => cur, (n) => { cur = n; }];
    },
    computed: (fn) => fn,
    cmux: (method, params) => cmuxCalls.push({ method, params }),
    sidebar: (fn) => { ctx.__render = fn; },
    ForEach: ({ items, key }, template) => {
      for (const item of items()) template(() => item, key(item));
      return view();
    },
    __cmuxCalls: cmuxCalls,
    __taps: taps,
  };
  for (const name of VIEWS) {
    ctx[name] = (...args) => {
      exercise(args);
      return view();
    };
  }

  vm.createContext(ctx);
  vm.runInContext(source, ctx, { filename: file });
  return ctx;
}

// Fixture helpers: the shape cmux documents for data.workspaces().
export const ws = (id, extra = {}) => ({
  id, title: id, selected: false, tabs: [], ...extra,
});

export const agent = (id, status, extra = {}) => ({
  id, kind: "claude", name: "Claude Code", status, lastActivityAt: 1000, ...extra,
});

// cmux's latestMessage for a reply: whitespace collapsed, then cut to 240
// characters plus "..." (Workspace.conversationMessagePreview, cmux 0.65.2).
export const preview = (message) => {
  const flat = message.replace(/\s+/g, " ").trim();
  return flat.length > 240 ? flat.slice(0, 240) + "..." : flat;
};

// The description the Stop hook writes for a reply when the turn ends at `at`.
export const stamped = (reply, at) => reply + "\n<!-- stop " + at + " -->";

export const LONG_ASK = [
  "## What changed",
  ...Array.from({ length: 12 }, (_, i) => `- Step ${i + 1} of the migration now runs in its own transaction.`),
  "",
  "Which approach do you want for the old rows?",
  "",
  "1. Backfill them in one migration",
  "2. Leave them and backfill on read",
  "",
  "[confidence: 8/10 — read both schemas]",
].join("\n");
