// What a model did during its call, read from the engine's own event stream:
// one line per command, file and message. The raw events stay next to it.

const oneLine = (text, limit = 240) => {
  const line = String(text ?? "").replace(/\s+/g, " ").trim();
  return line.length > limit ? line.slice(0, limit - 1) + "…" : line;
};

// Claude Code and OpenCode use almost the same tools under different spellings.
function toolStep(name, input = {}) {
  const tool = String(name).toLowerCase();
  const path = input.file_path ?? input.filePath ?? input.notebook_path ?? input.path;
  if (tool === "bash") return { kind: "run", text: input.command };
  if (tool === "read") return { kind: "read", text: path };
  if (["edit", "write", "multiedit", "notebookedit", "patch"].includes(tool)) return { kind: "edit", text: path };
  if (["grep", "glob", "ls", "list"].includes(tool)) return { kind: "search", text: [input.pattern, path].filter(Boolean).join(" in ") };
  return { kind: "tool", text: name };
}

const readers = {
  claude(events) {
    const calls = new Map();
    return events.flatMap(({ type, message }) => (Array.isArray(message?.content) ? message.content : []).flatMap((block) => {
      if (type === "assistant" && block.type === "text") return [{ kind: "says", text: block.text }];
      if (type === "assistant" && block.type === "tool_use") {
        const step = toolStep(block.name, block.input);
        calls.set(block.id, step);
        return [step];
      }
      if (block.type === "tool_result" && block.is_error && calls.has(block.tool_use_id)) calls.get(block.tool_use_id).failed = true;
      return [];
    }));
  },
  codex: (events) => events.filter(({ type }) => type === "item.completed").flatMap(({ item }) => ({
    command_execution: () => [{ kind: "run", text: item.command, failed: Number.isInteger(item.exit_code) && item.exit_code !== 0 }],
    file_change: () => (item.changes ?? []).map(({ path }) => ({ kind: "edit", text: path })),
    agent_message: () => [{ kind: "says", text: item.text }],
  })[item?.type]?.() ?? []),
  opencode: (events) => events.flatMap(({ type, part }) => {
    if (type === "text") return [{ kind: "says", text: part?.text }];
    return type === "tool_use" ? [{ ...toolStep(part?.tool, part?.state?.input), failed: part?.state?.status === "error" }] : [];
  }),
};

function parse(line) {
  try {
    const event = JSON.parse(line);
    return event && typeof event === "object" ? [event] : [];
  } catch {
    return [];
  }
}

// `folders` are the sandbox folders that would only make each path longer.
// Returns null when the events say nothing readable, which is not "no steps".
export function readActivity(engine, events, { folders = [], skills = [] } = {}) {
  const steps = (readers[engine]?.(events.split("\n").flatMap(parse)) ?? []).map(({ kind, text, failed }) => ({
    kind, failed: Boolean(failed), text: oneLine(folders.reduce((line, folder) => line.replaceAll(folder + "/", ""), String(text ?? ""))),
  })).filter(({ text }) => text);
  if (!steps.length) return null;
  const count = (kind) => steps.filter((step) => step.kind === kind).length;
  return {
    steps: steps.length, commands: count("run"), failed: steps.filter(({ failed }) => failed).length,
    edits: new Set(steps.filter(({ kind }) => kind === "edit").map(({ text }) => text)).size,
    // A skill the model never opened cannot have helped.
    unread: skills.filter((name) => !steps.some(({ kind, text }) => ["read", "run"].includes(kind) && text.includes("skills/" + name + "/"))),
    log: steps.map(({ kind, text, failed }, index) => String(index + 1).padStart(3) + "  " + kind.padEnd(7) + text + (failed ? "  [failed]" : "")).join("\n") + "\n",
  };
}
