import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, normalize, sep } from "node:path";
import { parse } from "yaml";

/** Where a Project names its Role Guides: which of its own files each Agent follows. */
export const ROLE_GUIDES_FILE = "forgequor/roles.yaml";

/** The Agents a Role Guide can be given to: every Agent a Step runs (the Orchestrator decides Gates and has none). */
export const GUIDED_AGENTS = ["griller", "spec-writer", "architect", "artist", "developer", "bugfixer", "reviewer-a", "reviewer-b", "consolidator", "combiner"] as const;

/** An Agent's Role Guides as text to add to its instructions ("" when it has none), or why they cannot be read. */
export type RoleGuides = { ok: true; text: string } | { ok: false; error: string };

const fail = (error: string): RoleGuides => ({ ok: false, error });

/** The guide paths a value names, or null when it names none properly. */
function pathsOf(value: unknown): string[] | null {
  const list = typeof value === "string" ? [value] : value;
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.every((p) => typeof p === "string" && p.trim() !== "") ? (list as string[]) : null;
}

const outside = (path: string) => isAbsolute(path) || normalize(path).split(/[\\/]/)[0] === "..";

/**
 * Reads the Role Guides the Project gives `agent`, from the Run's worktree (so a Run follows the guides of the branch it
 * works on). The whole roles file is checked on each read, so a mistake shows on the first Agent, not only on the one
 * it concerns. Never throws.
 */
export function roleGuidesFor(worktreePath: string, agent: string): RoleGuides {
  let raw: string;
  try {
    raw = readFileSync(join(worktreePath, ROLE_GUIDES_FILE), "utf8");
  } catch {
    return { ok: true, text: "" };
  }
  let doc: unknown;
  try {
    doc = parse(raw);
  } catch (e: any) {
    return fail(`${ROLE_GUIDES_FILE} is not valid YAML: ${String(e?.message ?? e).split("\n")[0]}`);
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) return fail(`${ROLE_GUIDES_FILE} must map Agent names to guide files.`);

  const guides = new Map<string, string[]>();
  for (const [name, value] of Object.entries(doc)) {
    if (!(GUIDED_AGENTS as readonly string[]).includes(name)) return fail(`${ROLE_GUIDES_FILE}: "${name}" is not an Agent. The Agents are: ${GUIDED_AGENTS.join(", ")}.`);
    const paths = pathsOf(value);
    if (!paths) return fail(`${ROLE_GUIDES_FILE}: ${name} must name a guide file, or a list of them.`);
    const away = paths.find(outside);
    if (away) return fail(`${ROLE_GUIDES_FILE}: ${away} is outside the repository.`);
    guides.set(name, paths);
  }

  const paths = guides.get(agent);
  if (!paths) return { ok: true, text: "" };
  const parts: string[] = [];
  for (const path of paths) {
    let content: string;
    try {
      // A link may point anywhere: the file it leads to must still be inside the worktree.
      const root = realpathSync(worktreePath);
      const real = realpathSync(join(root, path));
      if (!real.startsWith(root + sep)) return fail(`${ROLE_GUIDES_FILE}: ${path} is outside the repository.`);
      if (!statSync(real).isFile()) throw new Error("not a file");
      content = readFileSync(real, "utf8");
    } catch {
      return fail(`${ROLE_GUIDES_FILE} names ${path} for the ${agent}, but it is not a file on this branch.`);
    }
    parts.push(`--- ${path} ---\n${content.trimEnd()}`);
  }
  const intro = `The Project gives you these guides for your role (named in ${ROLE_GUIDES_FILE}). Read them in full before you start, and follow them in everything the instructions above leave open; where they disagree, the instructions above win.`;
  return { ok: true, text: [intro, ...parts].join("\n\n") };
}
