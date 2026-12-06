// The skills a station works with. A run keeps its own copy of each one, so a
// station gets exactly the text the owner approved, and the report can show it.
// The sandbox still sees none of the skills installed on the host: a call gets
// only the skills its station names in factory.yaml.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseFactoryYaml } from "./factory-definition.mjs";
import { hubRoot } from "./lib.mjs";

const folders = ["skills", ".agents/skills", ".claude/skills"];
const installedFolders = [".agents/skills", ".claude/skills", ".config/opencode/skills"];
const limits = { files: 100, bytes: 1_000_000 };
const sha256 = (content) => createHash("sha256").update(content).digest("hex");

function git(project, args, encoding = "utf8") {
  return execFileSync("git", ["-C", project.path, ...args], { encoding, maxBuffer: 2 * limits.bytes, stdio: ["ignore", "pipe", "pipe"] });
}

// A startup's skill is read from the pinned revision, like its other files.
function readCommitted(project, folder) {
  const entries = git(project, ["ls-tree", "-r", "-z", "-l", project.revision, "--", folder + "/"]).split("\0").filter(Boolean).map((line) => {
    const [, mode, object, size, path] = /^(\d+) \w+ ([a-f0-9]+) +(\S+)\t([\s\S]+)$/.exec(line);
    return { path: path.slice(folder.length + 1), regular: mode.startsWith("100"), executable: mode === "100755", size: Number(size), read: () => git(project, ["cat-file", "blob", object], null) };
  });
  return entries.some(({ path }) => path === "SKILL.md") ? entries : null;
}

function readLocal(folder) {
  if (!existsSync(join(folder, "SKILL.md"))) return null;
  // Installers often link the skill itself. Links inside it are refused below.
  const root = realpathSync(folder);
  return readdirSync(root, { recursive: true }).map(String).filter((path) => !/(^|\/)(\.git|\.DS_Store)(\/|$)/.test(path)).flatMap((path) => {
    const stat = lstatSync(join(root, path));
    if (stat.isDirectory()) return [];
    return [{ path, regular: stat.isFile(), executable: Boolean(stat.mode & 0o111), size: stat.size, read: () => readFileSync(join(root, path)) }];
  });
}

// The startup's own skill wins over the hub's, and the hub's over an installed one.
function findSkill(name, project) {
  const places = [
    ...(project ? folders.map((folder) => [project.name + "/" + folder + "/" + name, () => readCommitted(project, folder + "/" + name)]) : []),
    ...folders.map((folder) => [folder + "/" + name, () => readLocal(join(hubRoot, folder, name))]),
    ...installedFolders.map((folder) => ["~/" + folder + "/" + name, () => readLocal(join(homedir(), folder, name))]),
  ];
  for (const [source, read] of places) {
    const entries = read();
    if (entries) return { source, entries };
  }
  return null;
}

function describe(text, source) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  let description;
  try {
    description = parseFactoryYaml(front, source)?.description;
  } catch {
    // Agents accept an unquoted colon in this line, so it need not be valid YAML.
    description = /^description:[ \t]*(\S.*)$/m.exec(front)?.[1];
  }
  if (typeof description !== "string" || !description.trim()) throw new Error(source + "/SKILL.md: expected a description in its front matter.");
  return description.trim().replace(/\s+/g, " ").slice(0, 1000);
}

const digestOf = (files) => sha256(JSON.stringify(files
  .map(({ path, executable, content }) => [path, executable, sha256(content)]).sort(([a], [b]) => (a < b ? -1 : 1))));

// Every skill the stations of a line name, with its content.
export function resolveSkills(definition, project) {
  const wanted = new Map();
  for (const [id, station] of Object.entries(definition?.stations ?? {})) {
    for (const name of station.skills ?? []) if (!wanted.has(name)) wanted.set(name, id);
  }
  return [...wanted].map(([name, station]) => {
    const found = findSkill(name, project);
    if (!found) {
      throw new Error("stations." + station + ".skills: no skill " + name + ". " + (name === "deploy-your-startup"
        ? "Install it with: startup skills install"
        : "Add it as skills/" + name + "/SKILL.md to " + (project ? project.name + " or " : "") + "this hub, or install it for your coding agent."));
    }
    const { source, entries } = found;
    if (entries.some(({ regular }) => !regular)) throw new Error(source + ": a skill may only contain regular files.");
    if (entries.length > limits.files || entries.reduce((total, { size }) => total + size, 0) > limits.bytes) {
      throw new Error(source + ": a skill may have at most " + limits.files + " files and 1 MB.");
    }
    const files = entries.map(({ path, executable, read }) => ({ path, executable, content: read() }));
    const text = files.find(({ path }) => path === "SKILL.md").content.toString("utf8");
    return { name, description: describe(text, source), source, files, digest: digestOf(files) };
  });
}

const pinned = (directory, name) => join(directory, "skills", name);

export function pinSkills(skills, directory) {
  return skills.map(({ files, ...skill }) => {
    for (const { path, executable, content } of files) {
      const target = join(pinned(directory, skill.name), path);
      mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
      writeFileSync(target, content, { mode: executable ? 0o700 : 0o600, flag: "wx" });
    }
    return skill;
  });
}

// The pinned copies for one station, refused when one changed since the brief.
export function openSkills(run, directory, station) {
  return (station.skills ?? []).map((name) => {
    const skill = run.skills?.find((item) => item.name === name);
    const folder = pinned(directory, name);
    const entries = skill && statSync(folder, { throwIfNoEntry: false })?.isDirectory() ? readLocal(folder) : null;
    const intact = entries?.every(({ regular }) => regular) &&
      digestOf(entries.map(({ path, executable, read }) => ({ path, executable, content: read() }))) === skill.digest;
    if (!intact) throw new Error("The pinned skill " + name + " changed. Prepare a new run for approval.");
    return { name, description: skill.description, folder };
  });
}
