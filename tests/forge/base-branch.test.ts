import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createForge, type Forge, type Project, type RunDetail } from "../../src/forge/forge.js";
import { InvalidInputError } from "../../src/forge/errors.js";
import type { StepRequest } from "../../src/runner/runner.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeRunner } from "../harness/fake-runner.js";
import { createRepoWithBareRemote, git, type TempRemote, type TempRepo } from "../harness/git.js";

/** The Base branch of a Run, through the Forge core: real git with a bare remote that has a second branch, PostgreSQL, a fake code host. */

let pool: pg.Pool;
let drop: () => Promise<void>;
let worktrees: string;
let forge: Forge;
const runner = createFakeRunner();
const codex = createFakeRunner();
const codeHost = createFakeCodeHost();
const cleanups: Array<() => void> = [];
let counter = 0;

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  pool = db.pool;
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-base-"));
  forge = createForge({ pool, runner, artistRunner: codex, codeHost, worktreesRoot: worktrees });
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
  codex.use(() => {});
  codex.steps.length = 0;
  codeHost.pullRequests.length = 0;
  cleanups.splice(0).forEach((c) => c());
});

/** A Project whose remote has `main` (the default) and `integration`, which holds a file `main` does not. */
async function projectWithIntegration(): Promise<{ project: Project; repo: TempRepo; remote: TempRemote }> {
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/base-${++counter}.git` });
  cleanups.push(repo.cleanup, remote.cleanup);
  const project = await forge.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  remote.createBranch("integration");
  remote.advance("integration-only.txt", "on integration\n", { branch: "integration" });
  return { project, repo, remote };
}

async function launch(project: Project, input: { baseBranch?: string | null; workflow?: string; review?: "solo" | "duo" } = {}): Promise<RunDetail> {
  const started = await forge.startRun({ projectId: project.id, task: "Do the thing.", workflow: input.workflow, review: input.review, baseBranch: input.baseBranch });
  await forge.whenIdle();
  return forge.getRun(started.id);
}

describe("a Run with a Base branch", () => {
  it("starts from the Base branch, freshly fetched, not from the default branch", async () => {
    const { project, remote } = await projectWithIntegration();
    remote.advance("later.txt", "pushed after registering\n", { branch: "integration" });

    const run = await launch(project, { baseBranch: "integration" });

    expect(run.baseBranch).toBe("integration");
    expect(readFileSync(join(run.worktreePath!, "integration-only.txt"), "utf8")).toBe("on integration\n");
    expect(readFileSync(join(run.worktreePath!, "later.txt"), "utf8")).toBe("pushed after registering\n");
    expect(git(run.worktreePath!, "log", "--oneline", "origin/integration..HEAD")).toBe("");
  });

  it("opens its pull request against the Base branch", async () => {
    const { project } = await projectWithIntegration();
    runner.use((step) => {
      writeFileSync(join(step.cwd, "fix.txt"), "fix\n");
    });

    const run = await launch(project, { baseBranch: "integration" });

    expect(run.state).toBe("waiting");
    expect(codeHost.pullRequests).toMatchObject([{ head: run.branch, base: "integration" }]);
  });

  it("has the Reviewers and the Consolidator compare against the Base branch", async () => {
    const { project } = await projectWithIntegration();
    const play = (step: StepRequest) => {
      if (!isReviewer(step) && !isConsolidator(step)) {
        writeFileSync(join(step.cwd, "fix.txt"), "fix\n");
        writeFileSync(join(step.cwd, ".forgequor", "review-brief.md"), "What was done.\n");
        return;
      }
      return { status: "succeeded" as const, summary: "Summary: ok.\n\nVerdict: pass" };
    };
    runner.use(play);
    codex.use(play);

    await launch(project, { baseBranch: "integration", workflow: "bugfix", review: "duo" });

    const prompts = [...runner.steps, ...codex.steps].filter((s) => isReviewer(s) || isConsolidator(s)).map((s) => s.prompt);
    expect(prompts.length).toBeGreaterThanOrEqual(2);
    for (const prompt of prompts) {
      expect(prompt).toMatch(/git diff origin\/integration\.\.\.HEAD/);
      expect(prompt).not.toContain("origin/main");
    }
  });

  it("is shown in the Runs list", async () => {
    const { project } = await projectWithIntegration();

    const run = await launch(project, { baseBranch: "integration" });

    expect((await forge.listRuns({ projectId: project.id })).find((r) => r.id === run.id)).toMatchObject({ baseBranch: "integration" });
  });
});

describe("a Base branch the remote does not have", () => {
  it("is refused with a clear message, and nothing starts", async () => {
    const { project } = await projectWithIntegration();
    const before = (await forge.listRuns({ projectId: project.id })).length;

    const refusal = forge.startRun({ projectId: project.id, task: "Do the thing.", baseBranch: "nope" });

    await expect(refusal).rejects.toThrow(/Base branch "nope" does not exist on the remote/);
    await expect(refusal).rejects.toBeInstanceOf(InvalidInputError);
    expect(await forge.listRuns({ projectId: project.id })).toHaveLength(before);
    expect(runner.steps).toHaveLength(0);
  });

  it("is refused even when a stale local copy of the branch is still around", async () => {
    const { project, repo, remote } = await projectWithIntegration();
    await launch(project, { baseBranch: "integration" }); // fetched: origin/integration now exists locally
    git(remote.bare, "branch", "-D", "integration");
    expect(existsSync(repo.path)).toBe(true);

    await expect(forge.startRun({ projectId: project.id, task: "Again.", baseBranch: "integration" })).rejects.toThrow(/does not exist on the remote/);
  });
});

describe("a Run without a Base branch", () => {
  it("starts from the default branch, opens its pull request against it, and has no Base branch", async () => {
    const { project } = await projectWithIntegration();
    runner.use((step) => {
      writeFileSync(join(step.cwd, "fix.txt"), "fix\n");
    });

    const run = await launch(project);

    expect(run.baseBranch).toBeNull();
    expect(existsSync(join(run.worktreePath!, "integration-only.txt"))).toBe(false);
    expect(codeHost.pullRequests).toMatchObject([{ base: "main" }]);
  });

  it("is the same Run when the Base branch named is the default branch", async () => {
    const { project } = await projectWithIntegration();

    const run = await launch(project, { baseBranch: "main" });

    expect(run.baseBranch).toBeNull();
  });

  it("is the same Run when the Base branch is blank", async () => {
    const { project } = await projectWithIntegration();

    expect((await launch(project, { baseBranch: "  " })).baseBranch).toBeNull();
  });
});

describe("the launch checks read the Base branch", () => {
  const HOTFIX = `
name: hotfix
description: A quick fix.
inputs: [task]
steps:
  - id: fix
    type: agent
    agent: developer
  - id: final
    type: gate
    gate: final
    needs: [fix]
    on_reject: fix
`;

  it("offers the Project Workflows of the Base branch, freshly fetched", async () => {
    const { project, remote } = await projectWithIntegration();
    remote.advance("forgequor/workflows/hotfix.yaml", HOTFIX, { branch: "integration" });

    const onMain = await forge.listWorkflows(project.id);
    const onIntegration = await forge.listWorkflows(project.id, "integration");

    expect(onMain.workflows.map((w) => w.name)).not.toContain("hotfix");
    expect(onIntegration.workflows.map((w) => w.name)).toContain("hotfix");
  });

  it("launches a Project Workflow that only the Base branch has, and refuses it without", async () => {
    const { project, remote } = await projectWithIntegration();
    remote.advance("forgequor/workflows/hotfix.yaml", HOTFIX, { branch: "integration" });

    await expect(forge.startRun({ projectId: project.id, task: "Fix.", workflow: "hotfix" })).rejects.toThrow(/Unknown Workflow "hotfix"/);
    const run = await launch(project, { workflow: "hotfix", baseBranch: "integration" });

    expect(run.workflow).toBe("hotfix");
    expect(run.state).toBe("waiting");
  });

  it("tells the Run form what the Base branch holds of the art", async () => {
    const { project, remote } = await projectWithIntegration();
    remote.advance("art/new.png", "not really a png", { branch: "integration" });

    expect((await forge.artInfo(project.id)).images).not.toContain("art/new.png");
    expect((await forge.artInfo(project.id, "integration")).images).toContain("art/new.png");
  });
});

describe("the branches a Run can start from", () => {
  it("lists the remote's branches as last heard, the default branch first", async () => {
    const { project, remote } = await projectWithIntegration();
    remote.createBranch("alpha");
    await forge.refreshProject(project.id);

    const branches = await forge.listBranches(project.id);

    expect(branches).toEqual({ default: "main", branches: ["main", "alpha", "integration"] });
  });
});

const isReviewer = (step: StepRequest) => step.instructions.includes("You are the Reviewer");
const isConsolidator = (step: StepRequest) => step.instructions.includes("You are the Consolidator");

describe("a Base branch given as a pattern", () => {
  it("is refused: only an exact branch name exists", async () => {
    const { project } = await projectWithIntegration();

    await expect(forge.startRun({ projectId: project.id, task: "Do it.", baseBranch: "integ*" })).rejects.toThrow(/does not exist on the remote/);
  });
});
