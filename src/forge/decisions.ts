import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { MayChange } from "./deliverables.js";
import type { WorkflowContext } from "./workflow.js";

const run = promisify(execFile);

/** The files of a decisions folder that list its records: an Agent that adds a record may update them too. */
const INDEX_FILES = ["README.md", "index.md"];

/**
 * What an Agent may change in the Project's decisions folder: a record the Run's Base branch does not have (a new one, or
 * one this Run added), and the folder's index. A record the Base branch has is an accepted decision, never changed.
 */
export async function decisionsMayChange(ctx: WorkflowContext): Promise<MayChange> {
  const folder = `${ctx.project.decisionsFolder}/`;
  const accepted = await recordsOnBase(ctx, folder);
  return (path) => path.startsWith(folder) && (INDEX_FILES.includes(path.slice(folder.length)) || !accepted.has(path));
}

/** What an Agent that records decisions is told of them: where they go, and that an accepted one is superseded, never amended. */
export function decisionRules(folder: string, toldIn: string): string {
  return `- The Project keeps its decision records (ADRs) in ${folder}/. Never change, rename or delete a record already there: it is an accepted decision. To change a decision, write a new record that supersedes it and names the old one, and say in ${toldIn} that the old record's status is to be changed by the human after the merge. Besides new records, you may update the folder's index (its README.md or index.md) to list them.`;
}

/** The records the Base branch has in `folder`; those of HEAD when the Base branch cannot be read, so that nothing accepted is ever let through. */
async function recordsOnBase(ctx: WorkflowContext, folder: string): Promise<Set<string>> {
  const list = (ref: string) => run("git", ["ls-tree", "-r", "-z", "--name-only", ref, "--", folder], { cwd: ctx.worktreePath });
  const { stdout } = await list(`origin/${ctx.baseBranch}`).catch(() => list("HEAD"));
  return new Set(stdout.split("\0").filter(Boolean));
}
