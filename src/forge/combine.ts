import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import type { CodeHost } from "../codehost/codehost.js";
import { developerAgent } from "./developer.js";
import type { StepOutcome, StepTypeModule } from "./engine.js";
import { AssetNotFoundError, InvalidInputError } from "./errors.js";
import type { Extension } from "./extension.js";
import { requireSeat } from "./seats.js";
import { runAgentStep } from "./step.js";
import { agentStepType } from "./step-types.js";
import { loadBuiltInWorkflow, type StepDefinition } from "./workflow-definition.js";
import type { RunInput, RunPlan, Workflow, WorkflowContext } from "./workflow.js";
import {
  branchCommitSubjects,
  combinedBranches,
  commitSquash,
  dropSquash,
  fetchBranch,
  filesWithConflictMarkers,
  readReviewBrief,
  RUN_NOTES_DIR,
  squashBranch,
  unmergedFiles,
} from "./workspace.js";

/** Where the Combiner writes the commit message of a branch that has no open pull request to take it from. */
export const COMBINE_MESSAGE_FILE = `${RUN_NOTES_DIR}/combine-message.md`;

export const COMBINER_INSTRUCTIONS = `You are the Combiner on a Forgequor Run. Work only inside the current directory, which is this Run's own git worktree and branch.

Forgequor is squashing several branches into this one, one commit per branch. It has just squash-merged one branch into the worktree, uncommitted. Do only what the prompt asks:
- If files are in conflict, resolve every conflict, keeping the intent of both sides (for ROADMAP.md and CHANGELOG.md, keep both entries, in a sensible order). Remove every conflict marker and stage the files with git add. Change nothing else.
- If asked for a commit message, write one line to ${COMBINE_MESSAGE_FILE}: the subject of a commit that squashes the branch, following the Project's own conventions (CLAUDE.md, AGENTS.md, CONTRIBUTING.md, recent git log), at most 72 characters.
- Never commit: Forgequor makes the commit.`;

/** The `combine` Run's own record: its branches, in the order they are applied. */
function createCombineStore(pool: pg.Pool) {
  return {
    async branchesOf(runId: number): Promise<string[]> {
      const { rows } = await pool.query("SELECT branch FROM combine_branches WHERE run_id = $1 ORDER BY position", [runId]);
      return rows.map((r) => r.branch);
    },
    async insert(client: pg.PoolClient, runId: number, branches: string[]): Promise<void> {
      for (const [position, branch] of branches.entries()) {
        await client.query("INSERT INTO combine_branches (run_id, position, branch) VALUES ($1, $2, $3)", [runId, position, branch]);
      }
    },
  };
}
type CombineStore = ReturnType<typeof createCombineStore>;

/** The launch input of a `combine` Run: at least 2 distinct branches, in order, and an optional name for the new branch. */
export function combinePlan(store: CombineStore, input: RunInput): RunPlan {
  const branches = (input.branches ?? []).map((b) => (typeof b === "string" ? b.trim() : "")).filter(Boolean);
  if (branches.length < 2) throw new InvalidInputError("A combine Run takes at least 2 branches to combine.");
  const twice = branches.find((b, i) => branches.indexOf(b) !== i);
  if (twice) throw new InvalidInputError(`Branch "${twice}" is picked twice.`);
  const branchName = input.branchName?.trim() || null;
  const list = branches.join(", ");
  const title = `Combine ${list}`;
  return {
    title: input.title?.trim() || (title.length > 80 ? `${title.slice(0, 77).trimEnd()}...` : title),
    task: `Combine the branches ${list} into this branch, one squashed commit each, in that order (Forgequor applies them). When you are sent back, fix what the Checks, the Review or the Feedback point at, on the combined branch, keeping the intent of every combined branch.`,
    async check(repo) {
      for (const name of branchName ? [...branches, branchName] : branches) {
        if (!(await repo.isBranchName(name))) throw new InvalidInputError(`"${name}" is not a valid branch name.`);
      }
      for (const branch of branches) {
        const there = await repo.remoteHasBranch(branch);
        if (there === false) throw new InvalidInputError(`Branch "${branch}" does not exist on the remote: pick one of its branches.`);
        if (there === null) throw new InvalidInputError(`Branch "${branch}" could not be checked: the remote could not be reached.`);
      }
      if (branchName) {
        const there = await repo.remoteHasBranch(branchName);
        if (there === true) throw new InvalidInputError(`Branch "${branchName}" already exists on the remote: pick another name.`);
        if (there === null) throw new InvalidInputError(`Branch "${branchName}" could not be checked: the remote could not be reached.`);
      }
    },
    async store(client, runId) {
      await store.insert(client, runId, branches);
      // The Run works on that branch from the start: its worktree is created under this name.
      if (branchName) await client.query("UPDATE runs SET branch = $2 WHERE id = $1", [runId, branchName]);
    },
  };
}

const stop: StepOutcome = { next: "stop" };

/**
 * The `combine` Step type. First pass: squash-merges each branch of the Run, in order, into one commit of the Run's
 * branch ("<pull request title> (#n)" when the branch has an open pull request; else the Combiner writes the message).
 * A conflict goes to the Combiner (the Developer's seat); one it leaves unresolved opens an Escalation naming the branch
 * and the files. What is done is read from the commits' trailers, so a restarted Run goes on where it stopped. Sent back
 * (a Check, a Review, Feedback at the final Gate), the Step is the Developer's, on the combined branch.
 */
export function combineStepType(store: CombineStore, codeHost: CodeHost): StepTypeModule {
  const developer = agentStepType(new Map([[developerAgent.name, developerAgent]]));
  return {
    type: "combine",
    exhausted: (_step, attempts) => `The combined branch is still sent back after ${attempts} ${attempts === 1 ? "attempt" : "attempts"}.`,
    async execute(run) {
      const { ctx, step, state } = run;
      const branches = await store.branchesOf(ctx.run.id);
      const applied = await combinedBranches(ctx.worktreePath, ctx.baseBranch);
      const left = branches.filter((b) => !applied.includes(b));
      if (!left.length) {
        if (!state.sentBack && ctx.run.iteration === 1) return { next: "done" };
        return developer.execute({ ...run, step: { ...step, type: "agent", agent: developerAgent.name } as StepDefinition });
      }
      // Whatever a stopped pass left half-applied goes: the branch it was squashing is applied again.
      await dropSquash(ctx.worktreePath);
      for (const branch of left) {
        if (!(await ctx.stillRunning())) return stop;
        await fetchBranch(ctx.worktreePath, branch);
        const conflicts = await squashBranch(ctx.worktreePath, branch);
        const pr = await codeHost.openPullRequestOf({ owner: ctx.project.remoteOwner, repo: ctx.project.remoteName, branch }).catch(() => null);
        let message = pr ? `${pr.title} (#${pr.number})` : null;
        if (conflicts.length || !message) {
          const outcome = await askCombiner(ctx, step.id, branches.indexOf(branch) + 1, branch, conflicts, !message);
          if (outcome === "stopped") return stop;
          const still = [...new Set([...filesWithConflictMarkers(ctx.worktreePath, conflicts), ...(await unmergedFiles(ctx.worktreePath)).filter((f) => !conflicts.includes(f) || filesWithConflictMarkers(ctx.worktreePath, [f]).length)])];
          if (still.length) {
            await dropSquash(ctx.worktreePath);
            await ctx.openGate("escalation", `The conflict squashing branch "${branch}" could not be resolved.`, `Branch: ${branch}\nFiles still in conflict:\n${still.join("\n")}`);
            return stop;
          }
          message ??= readMessage(ctx.worktreePath) ?? (await fallbackMessage(ctx, branch));
        }
        await commitSquash(ctx.worktreePath, branch, message);
        ctx.changed();
      }
      return { next: "done" };
    },
  };
}

/** Runs the Combiner on the squash of `branch`: resolve `conflicts`, and write a commit message when asked. */
async function askCombiner(ctx: WorkflowContext, stepId: string, attempt: number, branch: string, conflicts: string[], wantsMessage: boolean): Promise<"done" | "stopped"> {
  const seat = await requireSeat(ctx, "developer", "Combiner");
  if (!seat) return "stopped";
  rmSync(join(ctx.worktreePath, COMBINE_MESSAGE_FILE), { force: true });
  const asks = [
    conflicts.length ? `Branch "${branch}" was squash-merged and these files are in conflict:\n${conflicts.map((f) => `- ${f}`).join("\n")}\nResolve every conflict, keeping the intent of both sides, and stage the files.` : `Branch "${branch}" was squash-merged cleanly.`,
    wantsMessage ? `It has no open pull request: write the commit message of its squash to ${COMBINE_MESSAGE_FILE}. Its commits, oldest first:\n${(await branchCommitSubjects(ctx.worktreePath, branch, ctx.baseBranch).catch(() => [])).map((s) => `- ${s}`).join("\n")}` : null,
  ];
  const result = await runAgentStep(ctx, seat, {
    name: "combiner",
    stepId,
    attempt,
    instructions: COMBINER_INSTRUCTIONS,
    title: "The Combiner",
    prompt: asks.filter(Boolean).join("\n\n"),
  });
  return result ? "done" : "stopped";
}

function readMessage(worktreePath: string): string | null {
  const file = join(worktreePath, COMBINE_MESSAGE_FILE);
  if (!existsSync(file)) return null;
  const line = readFileSync(file, "utf8").split("\n").map((l) => l.trim()).find(Boolean) ?? null;
  rmSync(file, { force: true });
  return line && line.length <= 72 ? line : null;
}

/** When nothing better was given: the branch's only commit subject, else a plain line naming the branch. */
async function fallbackMessage(ctx: WorkflowContext, branch: string): Promise<string> {
  const subjects = await branchCommitSubjects(ctx.worktreePath, branch, ctx.baseBranch).catch(() => []);
  return subjects.length === 1 ? subjects[0]! : `Combine ${branch}`;
}

/** The `combine` Workflow, from its YAML. */
export function createCombineWorkflow(store: CombineStore, codeHost: CodeHost): Workflow {
  return {
    name: "combine",
    inputs: ["branches", "review"],
    definition: loadBuiltInWorkflow("combine"),
    plan: (input) => combinePlan(store, input),
    publication: {
      async brief(ctx) {
        const branches = await store.branchesOf(ctx.run.id);
        const lines = await Promise.all(
          branches.map(async (b) => {
            const pr = await codeHost.openPullRequestOf({ owner: ctx.project.remoteOwner, repo: ctx.project.remoteName, branch: b }).catch(() => null);
            return `- \`${b}\`${pr ? `: #${pr.number} ${pr.title}` : ""}`;
          }),
        );
        const written = readReviewBrief(ctx.worktreePath);
        return [
          `This pull request combines ${branches.length} branches into one, a squashed commit each, in this order:`,
          lines.join("\n"),
          "Closing their pull requests and deleting the branches is left to you.",
          written,
        ]
          .filter(Boolean)
          .join("\n\n");
      },
    },
  };
}

/** Everything the Forge core gets of combining: the `combine` Workflow and its Step type. */
export function createCombineExtension(pool: pg.Pool, codeHost: CodeHost): Extension {
  const store = createCombineStore(pool);
  return {
    workflows: [createCombineWorkflow(store, codeHost)],
    gateKinds: [],
    stepTypes: [combineStepType(store, codeHost)],
    async detail() {
      return { assets: [], gates: new Map() };
    },
    async assetImage() {
      throw new AssetNotFoundError("A combine Run has no Assets.");
    },
  };
}

