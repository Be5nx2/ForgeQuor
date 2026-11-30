import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { titled } from "../../src/forge/combine.js";
import { createForge, type Forge, type Project, type RunDetail } from "../../src/forge/forge.js";
import type { StepRequest } from "../../src/runner/runner.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeRunner } from "../harness/fake-runner.js";
import { createRepoWithBareRemote, git, type TempRemote, type TempRepo } from "../harness/git.js";

/** The `combine` Workflow (cmb-01), through the Forge core: real git with a bare remote, PostgreSQL, a fake Runner and code host. */

let pool: pg.Pool;
let drop: () => Promise<void>;
let worktrees: string;
let forge: Forge;
const runner = createFakeRunner();
const codeHost = createFakeCodeHost();
const cleanups: Array<() => void> = [];
let counter = 0;

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  pool = db.pool;
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-combine-"));
  forge = createForge({ pool, runner, codeHost, worktreesRoot: worktrees });
});
afterAll(async () => {
  await forge.whenIdle();
  await drop();
  rmSync(worktrees, { recursive: true, force: true });
});
afterEach(async () => {
  await forge.whenIdle();
  runner.use(() => {});
  runner.steps.length = 0;
  codeHost.pullRequests.length = 0;
  cleanups.splice(0).forEach((c) => c());
});

const isCombiner = (s: StepRequest) => s.instructions.includes("You are the Combiner");
const isReviewer = (s: StepRequest) => s.instructions.includes("You are the Reviewer");
const isDeveloper = (s: StepRequest) => s.instructions.includes("You are the Developer");

/** A Project whose remote has three feature branches, each adding its own file and a line to CHANGELOG.md. */
async function projectWithBranches(): Promise<{ project: Project; repo: TempRepo; remote: TempRemote }> {
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/combine-${++counter}.git` });
  cleanups.push(repo.cleanup, remote.cleanup);
  const project = await forge.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  remote.advance("CHANGELOG.md", "# Changelog\n");
  for (const name of ["feat-a", "feat-b", "feat-c"]) {
    remote.createBranch(name);
    remote.advance(`${name}.txt`, `${name}\n`, { branch: name, message: `feat: ${name} file` });
  }
  return { project, repo, remote };
}

/** Opens a pull request on the fake code host, as a Run (or the human) left one for `branch`. */
async function openPrFor(project: Project, branch: string, title: string) {
  await codeHost.openPullRequest({ owner: project.remoteOwner, repo: project.remoteName, base: "main", head: branch, title, body: "" });
}

/** The fake Runner: the Reviewer passes, the Combiner writes `message` (and runs `resolve` first), the Developer runs `develop`. */
function play({ message = "feat: combined c", resolve, develop }: { message?: string; resolve?: (cwd: string) => void; develop?: (cwd: string) => void } = {}) {
  runner.use((step) => {
    if (isReviewer(step)) return { status: "succeeded" as const, summary: "Summary: ok.\n\nVerdict: pass" };
    if (isCombiner(step)) {
      resolve?.(step.cwd);
      writeFileSync(join(step.cwd, ".forgequor", "combine-message.md"), `${message}\n`);
      return;
    }
    if (isDeveloper(step)) develop?.(step.cwd);
  });
}

async function combine(project: Project, branches: string[], extra: { branchName?: string } = {}): Promise<RunDetail> {
  const started = await forge.startRun({ projectId: project.id, workflow: "combine", branches, ...extra });
  await forge.whenIdle();
  return forge.getRun(started.id);
}

const commitsOverBase = (run: RunDetail) => git(run.worktreePath!, "log", "--format=%s", "origin/main..HEAD").split("\n").reverse();

describe("a combine Run", () => {
  it("gives one commit per branch, in order, titled from each open pull request, else by the Combiner", async () => {
    const { project } = await projectWithBranches();
    await openPrFor(project, "feat-a", "feat: add a");
    await openPrFor(project, "feat-b", "feat: add b");
    play({ message: "feat: add c" });

    const run = await combine(project, ["feat-a", "feat-b", "feat-c"]);

    expect(commitsOverBase(run)).toEqual(["feat: add a (#1)", "feat: add b (#2)", "feat: add c"]);
    expect(git(run.worktreePath!, "ls-files")).toEqual(expect.stringContaining("feat-c.txt"));
    expect(runner.steps.filter(isCombiner)).toHaveLength(1);
    expect(run.gates.at(-1)).toMatchObject({ kind: "final", decision: null });
    expect(run.title).toBe("Combine feat-a, feat-b, feat-c");
    const brief = codeHost.pullRequests.find((p) => p.head === run.branch)!.comments.join("\n");
    expect(brief).toContain("`feat-a`: #1 feat: add a");
    expect(brief).toContain("`feat-c`");
  });

  it("has the Combiner resolve a conflict, keeping both sides, in that branch's one commit", async () => {
    const { project, remote } = await projectWithBranches();
    remote.advance("CHANGELOG.md", "# Changelog\n- a\n", { branch: "feat-a" });
    remote.advance("CHANGELOG.md", "# Changelog\n- b\n", { branch: "feat-b" });
    await openPrFor(project, "feat-a", "feat: add a");
    await openPrFor(project, "feat-b", "feat: add b");
    play({ resolve: (cwd) => {
      writeFileSync(join(cwd, "CHANGELOG.md"), "# Changelog\n- a\n- b\n");
      git(cwd, "add", "CHANGELOG.md");
    } });

    const run = await combine(project, ["feat-a", "feat-b"]);

    expect(commitsOverBase(run)).toEqual(["feat: add a (#1)", "feat: add b (#2)"]);
    expect(git(run.worktreePath!, "show", "HEAD:CHANGELOG.md")).toBe("# Changelog\n- a\n- b");
    expect(runner.steps.filter(isCombiner)[0]!.prompt).toContain("CHANGELOG.md");
  });

  it("opens an Escalation naming the branch and the files when the conflict stays unresolved", async () => {
    const { project, remote } = await projectWithBranches();
    remote.advance("CHANGELOG.md", "# Changelog\n- a\n", { branch: "feat-a" });
    remote.advance("CHANGELOG.md", "# Changelog\n- b\n", { branch: "feat-b" });
    await openPrFor(project, "feat-a", "feat: add a");
    await openPrFor(project, "feat-b", "feat: add b");
    play();

    const run = await combine(project, ["feat-a", "feat-b"]);

    const escalation = run.gates.find((g) => g.kind === "escalation")!;
    expect(escalation.reason).toContain('"feat-b"');
    expect(escalation.evidence).toContain("CHANGELOG.md");
    expect(commitsOverBase(run)).toEqual(["feat: add a (#1)"]);
    expect(git(run.worktreePath!, "status", "--porcelain")).toBe("");
  });

  it("works on the branch name the human gave", async () => {
    const { project } = await projectWithBranches();
    play();

    const run = await combine(project, ["feat-a", "feat-b"], { branchName: "combined/a-b" });

    expect(run.branch).toBe("combined/a-b");
    expect(git(run.worktreePath!, "rev-parse", "--abbrev-ref", "HEAD")).toBe("combined/a-b");
  });

  it("sends Feedback at the final Gate to the Developer, on the combined branch", async () => {
    const { project } = await projectWithBranches();
    play({ develop: (cwd) => {
      writeFileSync(join(cwd, "fix.txt"), "fixed\n");
      git(cwd, "add", "fix.txt");
      git(cwd, "commit", "-q", "-m", "fix: what the Feedback asked");
    } });
    const run = await combine(project, ["feat-a", "feat-b"]);
    const final = run.gates.find((g) => g.kind === "final")!;

    await forge.decideGate({ gateId: final.id, action: "reject", feedback: "Add fix.txt." });
    await forge.whenIdle();
    const after = await forge.getRun(run.id);

    expect(runner.steps.filter(isDeveloper)).toHaveLength(1);
    expect(runner.steps.filter(isDeveloper)[0]!.prompt).toContain("Add fix.txt.");
    expect(commitsOverBase(after).at(-1)).toBe("fix: what the Feedback asked");
    expect(runner.steps.filter(isCombiner)).toHaveLength(2);
  });
});

describe("launching a combine Run", () => {
  it("refuses fewer than 2 branches, one picked twice, a branch the remote lacks, and a new name that exists or is not a name", async () => {
    const { project } = await projectWithBranches();
    const launch = (branches: string[], branchName?: string) => forge.startRun({ projectId: project.id, workflow: "combine", branches, branchName });

    await expect(launch(["feat-a"])).rejects.toThrow(/at least 2 branches/);
    await expect(launch(["feat-a", "feat-a"])).rejects.toThrow(/picked twice/);
    await expect(launch(["feat-a", "ghost"])).rejects.toThrow(/"ghost" does not exist on the remote/);
    await expect(launch(["feat-a", "feat-b"], "feat-c")).rejects.toThrow(/"feat-c" already exists on the remote/);
    await expect(launch(["feat-a", "feat-b"], "a..b")).rejects.toThrow(/not a valid branch name/);
    expect(await forge.listRuns({ projectId: project.id })).toEqual([]);
  });

  it("is offered among the built-in Workflows, taking branches and a review mode", async () => {
    const { project } = await projectWithBranches();

    const combineOption = (await forge.listWorkflows(project.id)).workflows.find((w) => w.name === "combine");

    expect(combineOption).toMatchObject({ origin: "built-in", inputs: ["branches", "review"], reviewDefault: "solo", errors: [] });
  });
});

describe("the commit title taken from a pull request", () => {
  it("adds the number once, as a GitHub squash-merge does, and never twice", () => {
    expect(titled({ number: 7, title: "feat: add a" })).toBe("feat: add a (#7)");
    expect(titled({ number: 7, title: "feat: add a (#7) " })).toBe("feat: add a (#7)");
  });
});
