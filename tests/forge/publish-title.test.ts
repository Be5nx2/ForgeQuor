import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createForge, type Forge, type Project } from "../../src/forge/forge.js";
import { PR_TITLE_FILE } from "../../src/forge/workspace.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeRunner } from "../harness/fake-runner.js";
import { createRepoWithBareRemote, git, type TempRemote, type TempRepo } from "../harness/git.js";

/** Pull request title derived from the Developer's pr-title.md, through the Forge core. */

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
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-pr-title-"));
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
  codeHost.updatedPullRequests.length = 0;
  cleanups.splice(0).forEach((c) => c());
});

async function projectWithRemote(): Promise<{ project: Project; repo: TempRepo; remote: TempRemote }> {
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/pr-title-${++counter}.git` });
  cleanups.push(repo.cleanup, remote.cleanup);
  const project = await forge.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  return { project, repo, remote };
}

async function launch(project: Project, title = "The Run Title") {
  const started = await forge.startRun({ projectId: project.id, task: "Do the thing.", title });
  await forge.whenIdle();
  return forge.getRun(started.id);
}

/** Sets up the fake runner to write the given pr-title content and a commit on each call. */
function developerWritesPrTitle(prTitleContent: string | undefined, brief = "Brief.\n") {
  runner.use((step) => {
    writeFileSync(join(step.cwd, "work.txt"), "work\n");
    git(step.cwd, "add", ".");
    git(step.cwd, "commit", "-q", "-m", "feat: work");
    if (prTitleContent !== undefined) writeFileSync(join(step.cwd, PR_TITLE_FILE), prTitleContent);
    writeFileSync(join(step.cwd, ".forgequor/review-brief.md"), brief);
  });
}

describe("pull request title derived from pr-title.md (ap-11)", () => {
  it("uses the written title for the pull request when the Developer writes one valid line", async () => {
    const { project } = await projectWithRemote();
    developerWritesPrTitle("feat(jump): add double-jump mechanic\n");

    await launch(project, "The Run Title");

    expect(codeHost.pullRequests[0]!.title).toBe("feat(jump): add double-jump mechanic");
  });

  it("falls back to the Run title when pr-title.md is missing", async () => {
    const { project } = await projectWithRemote();
    developerWritesPrTitle(undefined);

    const run = await launch(project, "My Run Title");

    expect(codeHost.pullRequests[0]!.title).toBe("My Run Title");
  });

  it("falls back to the Run title when pr-title.md is empty", async () => {
    const { project } = await projectWithRemote();
    developerWritesPrTitle("\n");

    await launch(project, "My Run Title");

    expect(codeHost.pullRequests[0]!.title).toBe("My Run Title");
  });

  it("falls back to the Run title when pr-title.md has more than one non-empty line", async () => {
    const { project } = await projectWithRemote();
    developerWritesPrTitle("feat: first line\nfix: second line\n");

    await launch(project, "My Run Title");

    expect(codeHost.pullRequests[0]!.title).toBe("My Run Title");
  });

  it("falls back to the Run title when the line exceeds 72 characters", async () => {
    const { project } = await projectWithRemote();
    developerWritesPrTitle(`feat(jump): ${"x".repeat(62)}\n`); // exactly 73 chars

    await launch(project, "My Run Title");

    expect(codeHost.pullRequests[0]!.title).toBe("My Run Title");
  });

  it("updates the pull request title when the Developer writes a new title on a later Iteration", async () => {
    const { project } = await projectWithRemote();
    let n = 0;
    runner.use((step) => {
      n++;
      writeFileSync(join(step.cwd, `work-${n}.txt`), `${n}\n`);
      git(step.cwd, "add", ".");
      git(step.cwd, "commit", "-q", "-m", `feat: work ${n}`);
      writeFileSync(join(step.cwd, PR_TITLE_FILE), `feat: title iteration ${n}\n`);
      writeFileSync(join(step.cwd, ".forgequor/review-brief.md"), `Brief ${n}.\n`);
    });
    const first = await launch(project, "The Run Title");

    await forge.decideGate({ gateId: first.gates[0]!.id, action: "reject", feedback: "Do it again." });
    await forge.whenIdle();

    expect(codeHost.pullRequests[0]!.title).toBe("feat: title iteration 2");
    expect(codeHost.updatedPullRequests).toMatchObject([{ number: 1, title: "feat: title iteration 2" }]);
  });

  it("leaves the pull request title alone when the Developer writes no new title on a later Iteration", async () => {
    const { project } = await projectWithRemote();
    let n = 0;
    runner.use((step) => {
      n++;
      writeFileSync(join(step.cwd, `work-${n}.txt`), `${n}\n`);
      git(step.cwd, "add", ".");
      git(step.cwd, "commit", "-q", "-m", `feat: work ${n}`);
      if (n === 1) writeFileSync(join(step.cwd, PR_TITLE_FILE), "feat: original title\n");
      writeFileSync(join(step.cwd, ".forgequor/review-brief.md"), `Brief ${n}.\n`);
    });
    const first = await launch(project, "The Run Title");

    await forge.decideGate({ gateId: first.gates[0]!.id, action: "reject", feedback: "Do it again." });
    await forge.whenIdle();

    expect(codeHost.pullRequests[0]!.title).toBe("feat: original title");
    expect(codeHost.updatedPullRequests).toHaveLength(0);
  });
});
