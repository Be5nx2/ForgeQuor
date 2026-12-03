import { chmodSync, existsSync, readFileSync, realpathSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import { backfillConsumption } from "../../src/forge/consumption.js";
import { createForge, type Forge, type ForgeDeps, type Project, type RunDetail, type RunUpdate } from "../../src/forge/forge.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeRunner } from "../harness/fake-runner.js";
import { createRepoWithBareRemote, git, type TempRemote, type TempRepo } from "../harness/git.js";
import { eventually, until } from "../harness/wait.js";

let forge: Forge;
let pool: pg.Pool;
let drop: () => Promise<void>;
/** The Forge's clock; the real time when null. */
let fakeNow: Date | null = null;
let worktrees: string;
const runner = createFakeRunner();
const codeHost = createFakeCodeHost();
const cleanups: Array<() => void> = [];
let counter = 0;

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  pool = db.pool;
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-worktrees-"));
  forge = forgeWith({});
});
/** Another Forge on the same database, such as the one a restart creates, or one with other timeouts. */
function forgeWith(overrides: Partial<ForgeDeps>): Forge {
  // Most tests here launch the same Run twice on purpose; the duplicate launch window has its own tests, with its own Forge.
  const created = createForge({ pool, runner, codeHost, worktreesRoot: worktrees, now: () => fakeNow ?? new Date(), duplicateLaunchMs: 0, ...overrides });
  others.push(created);
  return created;
}
const others: Forge[] = [];
afterAll(async () => {
  await Promise.all(others.map((f) => f.whenIdle()));
  await forge.whenIdle();
  await drop();
  rmSync(worktrees, { recursive: true, force: true });
});
afterEach(async () => {
  // Paused Runs of one test must not be resumed by another test's clock: abandon them, as the human would.
  // Abandoning frees a slot: the Queued Run it promotes must settle (and may pause too) before the repository is deleted under it.
  for (let paused = await forge.listRuns({ state: "paused" }); paused.length; paused = await forge.listRuns({ state: "paused" })) {
    for (const run of paused) await forge.abandonRun(run.id);
    await forge.whenIdle();
  }
  fakeNow = null;
  runner.use(() => {});
  runner.steps.length = 0;
  codeHost.pullRequests.length = 0;
  codeHost.failWith(null);
  codeHost.failStateReads(null);
  codeHost.failBranchDeletion(null);
  codeHost.deletedBranches.length = 0;
  cleanups.splice(0).forEach((c) => c());
});

/** A registered Project whose `origin` is a real (bare) remote. */
async function projectWithRemote(): Promise<{ project: Project; repo: TempRepo; remote: TempRemote }> {
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/game-${++counter}.git` });
  cleanups.push(repo.cleanup, remote.cleanup);
  const project = await forge.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  return { project, repo, remote };
}

describe("starting a Run", () => {
  it("works in its own worktree and waits at the final Gate", async () => {
    const { project } = await projectWithRemote();

    const started = await forge.startRun({ projectId: project.id, title: "Add jump", task: "Make the player jump." });
    await forge.whenIdle();

    const run = await forge.getRun(started.id);
    expect(run.state).toBe("waiting");
    expect(run.title).toBe("Add jump");
    expect(run.branch).toMatch(/^forgequor\/.*add-jump/);
    expect(git(run.worktreePath!, "rev-parse", "--abbrev-ref", "HEAD")).toBe(run.branch);
    expect(runner.steps).toHaveLength(1);
    expect(runner.steps[0]!.cwd).toBe(run.worktreePath);
    expect(runner.steps[0]!.prompt).toContain("Make the player jump.");
    expect(run.attempts).toMatchObject([{ step: "developer", attempt: 1, status: "succeeded" }]);
    expect(run.gates).toMatchObject([{ kind: "final", actions: ["approve", "reject", "abandon"], decision: null }]);
  });
});

describe("the same launch sent more than once", () => {
  let guarded: Forge;
  beforeAll(() => {
    guarded = forgeWith({ duplicateLaunchMs: 10_000 });
  });
  const launch = (project: Project, task = "Make the player jump.") => guarded.startRun({ projectId: project.id, title: "Add jump", task });

  it("starts one Run when identical requests arrive together, and answers each with it", async () => {
    const { project } = await projectWithRemote();

    const answers = await Promise.all([launch(project), launch(project), launch(project)]);
    await guarded.whenIdle();

    expect(new Set(answers.map((r) => r.id)).size).toBe(1);
    expect(await forge.listRuns({ projectId: project.id })).toHaveLength(1);
  });

  it("answers an identical request within 10 seconds with the Run it already started", async () => {
    const { project } = await projectWithRemote();
    fakeNow = new Date("2026-11-30T12:00:00Z");
    const first = await launch(project);

    fakeNow = new Date("2026-11-30T12:00:09Z");
    const again = await launch(project);
    await guarded.whenIdle();

    expect(again.id).toBe(first.id);
    expect(await forge.listRuns({ projectId: project.id })).toHaveLength(1);
  });

  it("answers an identical request with the Run still being created, however long that takes", async () => {
    const { project } = await projectWithRemote();
    fakeNow = new Date("2026-11-30T12:00:00Z");
    const first = launch(project);

    fakeNow = new Date("2026-11-30T12:00:30Z");
    const again = launch(project);
    const [a, b] = await Promise.all([first, again]);
    await guarded.whenIdle();

    expect(b.id).toBe(a.id);
  });

  it("counts the 10 seconds from when the Run was created", async () => {
    const { project } = await projectWithRemote();
    fakeNow = new Date("2026-11-30T12:00:00Z");
    const first = launch(project);
    fakeNow = new Date("2026-11-30T12:00:05Z");
    await first;

    fakeNow = new Date("2026-11-30T12:00:14Z");
    const again = await launch(project);
    await guarded.whenIdle();

    expect(again.id).toBe((await first).id);
  });

  it("starts a new Run for an identical request after 10 seconds", async () => {
    const { project } = await projectWithRemote();
    fakeNow = new Date("2026-11-30T12:00:00Z");
    const first = await launch(project);

    fakeNow = new Date("2026-11-30T12:00:11Z");
    const later = await launch(project);
    await guarded.whenIdle();

    expect(later.id).not.toBe(first.id);
  });

  it("starts a Run for each different request arriving together (task or title)", async () => {
    const { project } = await projectWithRemote();

    const [jump, run, titled] = await Promise.all([
      launch(project, "Make the player jump."),
      launch(project, "Make the player run."),
      guarded.startRun({ projectId: project.id, title: "Add a jump", task: "Make the player jump." }),
    ]);
    await guarded.whenIdle();

    expect(new Set([jump.id, run.id, titled.id]).size).toBe(3);
    expect(await forge.listRuns({ projectId: project.id })).toHaveLength(3);
  });

  it("lets the same request through again once a refused one has failed", async () => {
    const { project } = await projectWithRemote();
    const refused = () => guarded.startRun({ projectId: project.id, title: "Add jump", task: "Make the player jump.", workflow: "nope" });

    await expect(refused()).rejects.toThrow(/Unknown Workflow/);
    await expect(refused()).rejects.toThrow(/Unknown Workflow/);
  });
});

async function runToEnd(project: Project, input: { task?: string; title?: string; trackerRef?: string } = {}) {
  const started = await forge.startRun({ projectId: project.id, task: input.task ?? "Do the thing.", ...input });
  await forge.whenIdle();
  return forge.getRun(started.id);
}

describe("the Run's Workflow", () => {
  it("is the developer Workflow unless another is named, in the Run and in the Runs list", async () => {
    const { project } = await projectWithRemote();

    const run = await runToEnd(project);

    expect(run.workflow).toBe("developer");
    expect((await forge.listRuns({ projectId: project.id }))[0]).toMatchObject({ id: run.id, workflow: "developer" });
  });

  it("makes a Run created before Workflows existed a developer Run", async () => {
    const { project } = await projectWithRemote();
    const { rows } = await pool.query(
      "INSERT INTO runs (project_id, title, task, state) VALUES ($1, 'Old', 'Old task', 'merged') RETURNING id",
      [project.id],
    );

    expect((await forge.getRun(Number(rows[0].id))).workflow).toBe("developer");
  });

  it("refuses to start a Run of an unknown Workflow", async () => {
    const { project } = await projectWithRemote();

    await expect(forge.startRun({ projectId: project.id, task: "Draw.", workflow: "nope" })).rejects.toThrow(/Unknown Workflow/);
  });
});

describe("the Run's starting point", () => {
  it("derives a title from the task and keeps the tracker reference", async () => {
    const { project } = await projectWithRemote();

    const run = await runToEnd(project, { task: "Add a double jump\nwith a short cooldown", trackerRef: "$12a" });

    expect(run.title).toBe("Add a double jump");
    expect(run.trackerRef).toBe("$12a");
  });

  it("starts from the freshly fetched default branch, not from the local checkout", async () => {
    const { project, remote } = await projectWithRemote();
    remote.advance("level-2.txt", "new level\n");

    const run = await runToEnd(project);

    expect(readFileSync(join(run.worktreePath!, "level-2.txt"), "utf8")).toBe("new level\n");
  });

  it("starts from the Project's main branch, not from a default branch the remote changed since registration", async () => {
    const { project, remote } = await projectWithRemote();
    remote.setDefaultBranch("trunk");
    remote.advance("only-on-trunk.txt", "trunk\n", { branch: "trunk" });

    const run = await runToEnd(project);

    expect(existsSync(join(run.worktreePath!, "only-on-trunk.txt"))).toBe(false);
    expect((await forge.listProjects()).find((p) => p.id === project.id)?.defaultBranch).toBe("main");
  });

  it("gives each Run its own worktree and branch", async () => {
    const { project } = await projectWithRemote();

    const a = await runToEnd(project, { task: "First" });
    const b = await runToEnd(project, { task: "First" });

    expect(a.worktreePath).not.toBe(b.worktreePath);
    expect(a.branch).not.toBe(b.branch);
    expect(existsSync(a.worktreePath!)).toBe(true);
    expect(existsSync(b.worktreePath!)).toBe(true);
  });
});

describe("the Developer's work", () => {
  it("keeps the Developer's own commits", async () => {
    const { project } = await projectWithRemote();
    runner.use((step) => {
      writeFileSync(join(step.cwd, "jump.gd"), "extends Node\n");
      git(step.cwd, "add", ".");
      git(step.cwd, "commit", "-q", "-m", "feat(player): add jump");
    });

    const run = await runToEnd(project);

    expect(git(run.worktreePath!, "log", "--format=%s", "origin/main..HEAD")).toBe("feat(player): add jump");
    // What a Gate offers to try in the Project's own checkout leans on it.
    expect(run.commits).toBe(1);
  });

  it("commits whatever the Developer left uncommitted", async () => {
    const { project } = await projectWithRemote();
    runner.use((step) => writeFileSync(join(step.cwd, "forgotten.gd"), "extends Node\n"));

    const run = await runToEnd(project);

    expect(git(run.worktreePath!, "status", "--porcelain")).toBe("");
    expect(git(run.worktreePath!, "show", "--name-only", "--format=", "HEAD")).toBe("forgotten.gd");
  });

  it("keeps Run Notes out of git without touching the Project's files", async () => {
    const { project, repo } = await projectWithRemote();
    runner.use((step) => {
      mkdirSync(join(step.cwd, ".forgequor"), { recursive: true });
      writeFileSync(join(step.cwd, ".forgequor", "review-brief.md"), "Test the jump.\n");
      writeFileSync(join(step.cwd, "jump.gd"), "extends Node\n");
    });

    const run = await runToEnd(project);

    expect(readFileSync(join(run.worktreePath!, ".forgequor", "review-brief.md"), "utf8")).toBe("Test the jump.\n");
    expect(git(run.worktreePath!, "ls-files")).not.toContain(".forgequor");
    expect(git(run.worktreePath!, "show", "--name-only", "--format=", "HEAD")).toBe("jump.gd");
    expect(git(repo.path, "status", "--porcelain")).toBe("");
    expect(existsSync(join(repo.path, ".gitignore"))).toBe(false);
  });

  it("tells the Developer where to write the Review Brief and how to commit", async () => {
    const { project } = await projectWithRemote();

    await runToEnd(project);

    expect(runner.steps[0]!.instructions).toContain(".forgequor/review-brief.md");
    expect(runner.steps[0]!.instructions).toMatch(/Conventional Commits/);
  });

  it("tells the Developer to run the tests its change touches and leave the whole suite to the Checks", async () => {
    const { project } = await projectWithRemote();

    await runToEnd(project);

    const instructions = runner.steps[0]!.instructions;
    expect(instructions).toMatch(/run only the test files your change touches/i);
    expect(instructions).toMatch(/do not run the whole test suite/i);
    expect(instructions).toMatch(/timed out/i);
  });

  it("tells the Developer to review its own change before the Review Brief", async () => {
    const { project } = await projectWithRemote();

    await runToEnd(project);

    const instructions = runner.steps[0]!.instructions;
    expect(instructions).toMatch(/before you write the Review Brief, review your own change/i);
    expect(instructions).toMatch(/requirement by requirement/i);
    expect(instructions).toMatch(/every doc the repository asks you to keep/i);
    expect(instructions).toMatch(/Role Guides/);
  });
});

describe("when the Developer cannot finish", () => {
  it("opens an Escalation with the error, which can only be abandoned", async () => {
    const { project } = await projectWithRemote();
    runner.use(() => ({ status: "failed", error: "claude crashed" }));

    const run = await runToEnd(project);

    expect(run.state).toBe("waiting");
    expect(run.attempts).toMatchObject([{ status: "failed", error: "claude crashed" }]);
    expect(run.gates).toMatchObject([{ kind: "escalation", actions: ["abandon"], evidence: "claude crashed" }]);
    expect(run.commits).toBe(0);
  });

  it("opens an Escalation when the Run cannot be set up", async () => {
    const { project, remote } = await projectWithRemote();
    rmSync(remote.bare, { recursive: true, force: true });

    const run = await runToEnd(project);

    expect(run.gates).toMatchObject([{ kind: "escalation" }]);
    expect(runner.steps).toHaveLength(0);
  });
});

const BRIEF = ".forgequor/review-brief.md";

function developerCommits(step: { cwd: string }, brief?: string) {
  writeFileSync(join(step.cwd, "jump.gd"), "extends Node\n");
  git(step.cwd, "add", ".");
  git(step.cwd, "commit", "-q", "-m", "feat(player): add jump");
  if (brief !== undefined) writeFileSync(join(step.cwd, BRIEF), brief);
}

describe("the pull request", () => {
  it("pushes the branch and opens a ready pull request with the task and a Run reference, before the final Gate", async () => {
    const { project, remote } = await projectWithRemote();
    runner.use((step) => developerCommits(step, "Test the jump on level 1.\n"));

    const run = await runToEnd(project, { title: "Add jump", task: "Make the player jump." });

    expect(git(remote.bare, "branch", "--list", run.branch!)).toContain(run.branch);
    expect(codeHost.pullRequests).toHaveLength(1);
    const pr = codeHost.pullRequests[0]!;
    expect(pr).toMatchObject({ owner: "acme", base: "main", head: run.branch, title: "Add jump" });
    expect(pr.repo).toBe(project.remoteName);
    expect(pr.body).toContain("Make the player jump.");
    expect(pr.body).toContain(`Forgequor Run #${run.id}`);
    expect(run).toMatchObject({ state: "waiting", prNumber: pr.number, prUrl: pr.url });
    expect(run.gates).toMatchObject([{ kind: "final" }]);
  });

  it("posts the Review Brief as a comment", async () => {
    const { project } = await projectWithRemote();
    runner.use((step) => developerCommits(step, "Test the jump on level 1.\n"));

    await runToEnd(project);

    expect(codeHost.pullRequests[0]!.comments).toEqual(["Test the jump on level 1.\n"]);
  });

  it("says no brief was written when the Developer left none", async () => {
    const { project } = await projectWithRemote();
    runner.use((step) => developerCommits(step));

    const run = await runToEnd(project);

    expect(run.state).toBe("waiting");
    expect(codeHost.pullRequests[0]!.comments).toHaveLength(1);
    expect(codeHost.pullRequests[0]!.comments[0]).toMatch(/no Review Brief/i);
  });

  it("refuses to push, and opens an Escalation, when a commit adds Run Notes", async () => {
    const { project, remote } = await projectWithRemote();
    runner.use((step) => {
      developerCommits(step, "Brief.\n");
      git(step.cwd, "add", "-f", BRIEF);
      git(step.cwd, "commit", "-q", "-m", "chore: oops");
    });

    const run = await runToEnd(project);

    expect(run.state).toBe("waiting");
    expect(run.gates).toMatchObject([{ kind: "escalation", actions: ["abandon"], reason: expect.stringMatching(/Run Notes/) }]);
    expect(git(remote.bare, "branch", "--list", run.branch!)).toBe("");
    expect(codeHost.pullRequests).toHaveLength(0);
  });

  it("opens an Escalation when the pull request cannot be opened", async () => {
    const { project } = await projectWithRemote();
    runner.use((step) => developerCommits(step));
    codeHost.failWith("gh: not authenticated");

    const run = await runToEnd(project);

    expect(run.gates).toMatchObject([{ kind: "escalation", evidence: expect.stringContaining("not authenticated") }]);
    expect(run.prUrl).toBeNull();
  });
});

describe("Checks", () => {
  /** A Check that notes when it starts and ends in `log`, and holds until the test creates `go`: two Runs' Checks overlapping would show. */
  function heldCheck() {
    const dir = mkdtempSync(join(tmpdir(), "forgequor-held-check-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const log = join(dir, "log");
    const go = join(dir, "go");
    const command = `echo start >> ${log}; while [ ! -f ${go} ]; do sleep 0.02; done; echo end >> ${log}`;
    return { command, lines: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []), release: () => writeFileSync(go, "") };
  }

  it("runs the Checks of one Run at a time, across Projects, and says which Run the other waits for", async () => {
    const held = heldCheck();
    const a = (await projectWithRemote()).project;
    const b = (await projectWithRemote()).project;
    await forge.setChecks(a.id, [held.command]);
    await forge.setChecks(b.id, [held.command]);

    const runs = await Promise.all([forge.startRun({ projectId: a.id, task: "A." }), forge.startRun({ projectId: b.id, task: "B." })]);
    const [holder, waiter] = await until(async () => {
      const details = await Promise.all(runs.map((r) => forge.getRun(r.id)));
      const waiting = details.find((d) => d.checksWaitingFor !== null);
      expect(waiting).toBeDefined();
      return [details.find((d) => d !== waiting)!, waiting!];
    });

    expect(waiter.checksWaitingFor).toBe(holder.id);
    expect(held.lines()).toEqual(["start"]);
    held.release();
    await forge.whenIdle();

    expect(held.lines()).toEqual(["start", "end", "start", "end"]);
    for (const r of runs) expect((await forge.getRun(r.id)).checksWaitingFor).toBeNull();
  });

  it("passes the turn on when the Run holding it is abandoned while its Checks run", async () => {
    const held = heldCheck();
    const a = (await projectWithRemote()).project;
    const b = (await projectWithRemote()).project;
    await forge.setChecks(a.id, [held.command]);
    await forge.setChecks(b.id, [held.command]);

    const runs = await Promise.all([forge.startRun({ projectId: a.id, task: "A." }), forge.startRun({ projectId: b.id, task: "B." })]);
    const waiter = await until(async () => {
      const details = await Promise.all(runs.map((r) => forge.getRun(r.id)));
      const waiting = details.find((d) => d.checksWaitingFor !== null);
      expect(waiting).toBeDefined();
      return waiting!;
    });

    await forge.abandonRun(waiter.checksWaitingFor!);
    await until(() => expect(held.lines()).toEqual(["start", "start"]));
    held.release();
    await forge.whenIdle();

    expect((await forge.getRun(waiter.id)).checks).toMatchObject([{ exitStatus: 0 }]);
    expect((await forge.getRun(waiter.id)).checksWaitingFor).toBeNull();
  });

  it("drops a Run abandoned while it waits for its turn: its Checks never run", async () => {
    const held = heldCheck();
    const a = (await projectWithRemote()).project;
    const b = (await projectWithRemote()).project;
    await forge.setChecks(a.id, [held.command]);
    await forge.setChecks(b.id, [held.command]);

    const runs = await Promise.all([forge.startRun({ projectId: a.id, task: "A." }), forge.startRun({ projectId: b.id, task: "B." })]);
    const waiter = await until(async () => {
      const details = await Promise.all(runs.map((r) => forge.getRun(r.id)));
      const waiting = details.find((d) => d.checksWaitingFor !== null);
      expect(waiting).toBeDefined();
      return waiting!;
    });

    await forge.abandonRun(waiter.id);
    held.release();
    await forge.whenIdle();

    expect(held.lines()).toEqual(["start", "end"]);
    expect((await forge.getRun(waiter.id)).checks).toEqual([]);
  });

  /** The fake Developer commits `file` on the Run's branch. */
  function developerCommits(file: string) {
    runner.use((step) => {
      mkdirSync(dirname(join(step.cwd, file)), { recursive: true });
      writeFileSync(join(step.cwd, file), "changed\n");
      git(step.cwd, "add", file);
      git(step.cwd, "commit", "-m", `change ${file}`);
    });
  }

  it("runs only the Quick Checks, given the Run's base, when the change touches no Wide Path", async () => {
    const { project } = await projectWithRemote();
    await forge.setChecks(project.id, ["echo full"]);
    await forge.setQuickChecks(project.id, { quickChecks: ["echo quick $FORGEQUOR_BASE_REF"], widePaths: ["db"] });
    developerCommits("src/jump.ts");

    const run = await runToEnd(project);

    expect(run.checks).toMatchObject([{ command: "echo quick $FORGEQUOR_BASE_REF", exitStatus: 0 }]);
    expect(run.checks[0]!.output.trim()).toBe("quick origin/main");
  });

  it("runs the Checks when the change touches a Wide Path", async () => {
    const { project } = await projectWithRemote();
    await forge.setChecks(project.id, ["echo full"]);
    await forge.setQuickChecks(project.id, { quickChecks: ["echo quick"], widePaths: ["db"] });
    developerCommits("db/001_jump.sql");

    const run = await runToEnd(project);

    expect(run.checks.map((c) => c.command)).toEqual(["echo full"]);
  });

  it("runs the Checks for a Wide Path the Developer changed without committing, or moved a file out of", async () => {
    const { project, repo } = await projectWithRemote();
    mkdirSync(join(repo.path, "db"), { recursive: true });
    writeFileSync(join(repo.path, "db", "001.sql"), "-- first\n");
    git(repo.path, "add", "db");
    git(repo.path, "commit", "-m", "add db");
    git(repo.path, "push", "origin", "HEAD");
    await forge.setChecks(project.id, ["echo full"]);
    await forge.setQuickChecks(project.id, { quickChecks: ["echo quick"], widePaths: ["db"] });

    runner.use((step) => writeFileSync(join(step.cwd, "db", "002.sql"), "-- untracked\n"));
    const untracked = await runToEnd(project, { task: "Untracked." });
    runner.use((step) => {
      git(step.cwd, "mv", "db/001.sql", "first.sql");
      git(step.cwd, "commit", "-m", "move it out");
    });
    const moved = await runToEnd(project, { task: "Moved." });

    expect(untracked.checks.map((c) => c.command)).toEqual(["echo full"]);
    expect(moved.checks.map((c) => c.command)).toEqual(["echo full"]);
  });

  it("keeps and tidies a Project's Quick Checks and Wide Paths, and refuses a path outside the repository", async () => {
    const { project } = await projectWithRemote();

    const saved = await forge.setQuickChecks(project.id, { quickChecks: [" npm run quick ", ""], widePaths: ["db/", "db", " package.json", ""] });

    expect(saved).toMatchObject({ quickChecks: ["npm run quick"], widePaths: ["db", "package.json"] });
    await expect(forge.setQuickChecks(project.id, { quickChecks: [], widePaths: ["../elsewhere"] })).rejects.toThrow(/not a path inside the repository/);
  });

  it("a Project with no Checks goes straight to the pull request", async () => {
    const { project } = await projectWithRemote();

    const run = await runToEnd(project);

    expect(run.checks).toEqual([]);
    expect(run.gates).toMatchObject([{ kind: "final" }]);
  });

  it("runs the Checks in order in the worktree, and records each command's status and output", async () => {
    const { project } = await projectWithRemote();
    await forge.setChecks(project.id, ["pwd", "echo built; echo warn >&2"]);

    const run = await runToEnd(project);

    expect(run.gates).toMatchObject([{ kind: "final" }]);
    expect(run.checks).toMatchObject([
      { attempt: 1, command: "pwd", exitStatus: 0 },
      { attempt: 1, command: "echo built; echo warn >&2", exitStatus: 0 },
    ]);
    expect(realpathSync(run.checks[0]!.output.trim())).toBe(realpathSync(run.worktreePath!));
    expect(run.checks[1]!.output).toContain("built");
    expect(run.checks[1]!.output).toContain("warn");
    expect(codeHost.pullRequests).toHaveLength(1);
  });

  it("stops at the first failing Check", async () => {
    const { project } = await projectWithRemote();
    await forge.setChecks(project.id, ["exit 1", "touch second-ran"]);

    const run = await runToEnd(project);

    expect(run.checks.map((c) => c.command)).toEqual(["exit 1", "exit 1", "exit 1"]);
    expect(existsSync(join(run.worktreePath!, "second-ran"))).toBe(false);
  });

  it("sends a failure's output back to the Developer, who gets a second try", async () => {
    const { project } = await projectWithRemote();
    await forge.setChecks(project.id, ["test -f fixed.txt || { echo missing fixed.txt; exit 2; }"]);
    runner.use((step) => {
      if (runner.steps.length === 2) writeFileSync(join(step.cwd, "fixed.txt"), "ok\n");
    });

    const run = await runToEnd(project);

    expect(runner.steps).toHaveLength(2);
    expect(runner.steps[1]!.prompt).toContain("missing fixed.txt");
    expect(run.attempts).toMatchObject([
      { step: "developer", attempt: 1, status: "succeeded" },
      { step: "developer", attempt: 2, status: "succeeded" },
    ]);
    expect(run.checks).toMatchObject([
      { attempt: 1, exitStatus: 2, output: expect.stringContaining("missing fixed.txt") },
      { attempt: 2, exitStatus: 0 },
    ]);
    expect(run.gates).toMatchObject([{ kind: "final" }]);
    expect(codeHost.pullRequests).toHaveLength(1);
  });

  it("gives up after 2 extra attempts: an Escalation names the failing Check and its output, and nothing is pushed", async () => {
    const { project, remote } = await projectWithRemote();
    await forge.setChecks(project.id, ["true", "echo boom; exit 3"]);

    const run = await runToEnd(project);

    expect(runner.steps).toHaveLength(3);
    expect(run.state).toBe("waiting");
    expect(run.gates).toMatchObject([
      { kind: "escalation", actions: ["abandon"], evidence: expect.stringContaining("echo boom; exit 3") },
    ]);
    expect(run.gates[0]!.evidence).toContain("boom");
    expect(run.checks.filter((c) => c.exitStatus !== 0)).toHaveLength(3);
    expect(codeHost.pullRequests).toHaveLength(0);
    expect(git(remote.bare, "branch", "--list", run.branch!)).toBe("");
  });

  it("can be edited, and an empty list clears them", async () => {
    const { project } = await projectWithRemote();

    const edited = await forge.setChecks(project.id, ["npm test", "  ", "npm run lint"]);
    expect(edited.checks).toEqual(["npm test", "npm run lint"]);
    expect((await forge.listProjects()).find((p) => p.id === project.id)?.checks).toEqual(["npm test", "npm run lint"]);

    expect((await forge.setChecks(project.id, [])).checks).toEqual([]);
  });
});

describe("deciding a Gate", () => {
  it("approving the final Gate makes the Run Approved and clears it from the open Gates", async () => {
    const { project } = await projectWithRemote();
    const waiting = await runToEnd(project);

    const run = await forge.decideGate({ gateId: waiting.gates[0]!.id, action: "approve" });

    expect(run.state).toBe("approved");
    expect(run.gates).toMatchObject([{ kind: "final", decision: "approve" }]);
    expect(run.gates[0]!.decidedAt).not.toBeNull();
    expect((await forge.listOpenGates()).map((g) => g.runId)).not.toContain(run.id);
  });

  it("abandoning a Gate makes the Run Abandoned and archives it", async () => {
    const { project } = await projectWithRemote();
    runner.use(() => ({ status: "failed", error: "claude crashed" }));
    const waiting = await runToEnd(project);

    const run = await forge.decideGate({ gateId: waiting.gates[0]!.id, action: "abandon" });

    expect(run.state).toBe("abandoned");
    expect(run.gates).toMatchObject([{ kind: "escalation", decision: "abandon" }]);
    expect(run.archivedAt).not.toBeNull();
    expect(existsSync(run.worktreePath!)).toBe(false);
  });

  it("refuses a choice the Gate does not offer, and a Gate already decided", async () => {
    const { project } = await projectWithRemote();
    runner.use(() => ({ status: "failed", error: "claude crashed" }));
    const escalated = await runToEnd(project);
    runner.use(() => {});
    const finished = await runToEnd(project);
    await forge.decideGate({ gateId: finished.gates[0]!.id, action: "approve" });

    await expect(forge.decideGate({ gateId: escalated.gates[0]!.id, action: "approve" })).rejects.toThrow(/cannot be approved/);
    await expect(forge.decideGate({ gateId: finished.gates[0]!.id, action: "abandon" })).rejects.toThrow(/already decided/);
    expect((await forge.getRun(escalated.id)).state).toBe("waiting");
    expect((await forge.getRun(finished.id)).state).toBe("approved");
  });
});

describe("rejecting a developer Run with Feedback", () => {
  /** A Developer that commits a new file per call, so each Iteration adds its own commit. */
  function commitsEachTime(brief: (n: number) => string) {
    let n = 0;
    return (step: { cwd: string }) => {
      n++;
      writeFileSync(join(step.cwd, `work-${n}.txt`), `${n}\n`);
      git(step.cwd, "add", ".");
      git(step.cwd, "commit", "-q", "-m", `feat: work ${n}`);
      writeFileSync(join(step.cwd, BRIEF), brief(n));
    };
  }

  it("starts a new Iteration in the same worktree, then reopens the final Gate on the same pull request with a new Review Brief", async () => {
    const { project, remote } = await projectWithRemote();
    runner.use(commitsEachTime((n) => `Brief ${n}.\n`));
    const first = await runToEnd(project, { task: "Make the player jump." });

    await forge.decideGate({ gateId: first.gates[0]!.id, action: "reject", feedback: "  Jump higher.  " });
    await forge.whenIdle();
    const run = await forge.getRun(first.id);

    expect(run.state).toBe("waiting");
    expect(run.iteration).toBe(2);
    expect(run.worktreePath).toBe(first.worktreePath);
    expect(run.gates).toMatchObject([
      { kind: "final", decision: "reject", feedback: "Jump higher." },
      { kind: "final", decision: null, actions: ["approve", "reject", "abandon"] },
    ]);
    expect(run.iterations).toEqual([
      { number: 1, feedback: null },
      { number: 2, feedback: "Jump higher." },
    ]);
    expect(run.attempts.map((a) => [a.iteration, a.attempt])).toEqual([[1, 1], [2, 1]]);
    expect(codeHost.pullRequests).toHaveLength(1);
    expect(codeHost.pullRequests[0]!.comments).toEqual(["Brief 1.\n", "Brief 2.\n"]);
    expect(git(remote.bare, "log", "--format=%s", run.branch!)).toContain("feat: work 2");
  });

  it("does not post the previous Iteration's Review Brief again when the Developer writes none", async () => {
    const { project } = await projectWithRemote();
    let n = 0;
    runner.use((step) => {
      if (++n === 1) developerCommits(step, "Brief 1.\n");
      else {
        writeFileSync(join(step.cwd, "more.txt"), "more\n");
        git(step.cwd, "add", ".");
        git(step.cwd, "commit", "-q", "-m", "feat: more");
      }
    });
    const first = await runToEnd(project);

    await forge.decideGate({ gateId: first.gates[0]!.id, action: "reject", feedback: "More." });
    await forge.whenIdle();

    expect(codeHost.pullRequests[0]!.comments).toEqual(["Brief 1.\n", expect.stringMatching(/no Review Brief/i)]);
  });

  it("gives the Developer the task, this Feedback and the earlier ones", async () => {
    const { project } = await projectWithRemote();
    const first = await runToEnd(project, { task: "Make the player jump." });
    await forge.decideGate({ gateId: first.gates[0]!.id, action: "reject", feedback: "Jump higher." });
    await forge.whenIdle();
    const second = await forge.getRun(first.id);
    await forge.decideGate({ gateId: second.gates[1]!.id, action: "reject", feedback: "Add a sound." });
    await forge.whenIdle();

    const prompt = runner.steps.at(-1)!.prompt;
    expect(prompt).toContain("Make the player jump.");
    expect(prompt).toContain("1. Jump higher.");
    expect(prompt).toContain("2. Add a sound.");
    expect((await forge.getRun(first.id)).iteration).toBe(3);
  });

  it("runs the Checks again with a fresh retry budget", async () => {
    const { project } = await projectWithRemote();
    await forge.setChecks(project.id, ["test -f ok.txt || { echo missing; exit 1; }"]);
    let calls = 0;
    runner.use((step) => {
      calls++;
      if (calls !== 1) writeFileSync(join(step.cwd, "ok.txt"), "ok\n");
    });
    const first = await runToEnd(project);
    expect(first.attempts).toHaveLength(2);
    runner.use(() => {});
    const gate = first.gates.find((g) => g.kind === "final")!;

    await forge.decideGate({ gateId: gate.id, action: "reject", feedback: "Again." });
    await forge.whenIdle();
    const run = await forge.getRun(first.id);

    expect(run.state).toBe("waiting");
    expect(run.checks.filter((c) => c.iteration === 2)).toMatchObject([{ attempt: 1, exitStatus: 0 }]);
  });

  it("requires a written Feedback and refuses to reject an Escalation", async () => {
    const { project } = await projectWithRemote();
    const finished = await runToEnd(project);
    runner.use(() => ({ status: "failed", error: "claude crashed" }));
    const escalated = await runToEnd(project);

    await expect(forge.decideGate({ gateId: finished.gates[0]!.id, action: "reject", feedback: "   " })).rejects.toThrow(/Feedback/);
    await expect(forge.decideGate({ gateId: escalated.gates[0]!.id, action: "reject", feedback: "No." })).rejects.toThrow(/only be abandoned/);
    expect((await forge.getRun(finished.id)).state).toBe("waiting");
    expect((await forge.getRun(escalated.id)).state).toBe("waiting");
  });

  it("can still be abandoned after a rejection", async () => {
    const { project } = await projectWithRemote();
    const first = await runToEnd(project);
    await forge.decideGate({ gateId: first.gates[0]!.id, action: "reject", feedback: "Redo." });
    await forge.whenIdle();
    const second = await forge.getRun(first.id);

    const run = await forge.decideGate({ gateId: second.gates[1]!.id, action: "abandon" });

    expect(run.state).toBe("abandoned");
  });
});

describe("finding Runs", () => {
  it("lists Runs by Project and state, and every open Gate with its Run's title", async () => {
    const one = await projectWithRemote();
    const two = await projectWithRemote();
    await runToEnd(one.project, { title: "In one" });
    await runToEnd(two.project, { title: "In two" });

    expect((await forge.listRuns({ projectId: one.project.id })).map((r) => r.title)).toEqual(["In one"]);
    expect((await forge.listRuns({ projectId: two.project.id, state: "running" }))).toEqual([]);
    expect((await forge.listRuns({ projectId: two.project.id, state: "waiting" })).map((r) => r.title)).toEqual(["In two"]);
    const gates = await forge.listOpenGates();
    expect(gates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ runTitle: "In one", projectId: one.project.id, projectName: one.project.name, kind: "final" }),
        expect.objectContaining({ runTitle: "In two", projectId: two.project.id, projectName: two.project.name, kind: "final" }),
      ]),
    );
  });
});

/** Starts a Run whose Developer commits real work, and approves it so it waits for the merge. */
async function approvedRun(project: Project) {
  runner.use((step) => developerCommits(step));
  const waiting = await runToEnd(project);
  return forge.decideGate({ gateId: waiting.gates[0]!.id, action: "approve" });
}

describe("abandoning a Run", () => {
  it("closes the pull request, archives the Run, and settles the open Gate", async () => {
    const { project } = await projectWithRemote();
    runner.use((step) => developerCommits(step));
    const waiting = await runToEnd(project);

    const run = await forge.abandonRun(waiting.id);

    expect(run.state).toBe("abandoned");
    expect(codeHost.pullRequests.map((p) => p.state)).toEqual(["closed"]);
    expect(existsSync(run.worktreePath!)).toBe(false);
    expect(run.gates).toMatchObject([{ decision: "abandon" }]);
    expect((await forge.listOpenGates()).map((g) => g.runId)).not.toContain(run.id);
  });

  it("also closes the pull request when abandoning through the final Gate", async () => {
    const { project } = await projectWithRemote();
    runner.use((step) => developerCommits(step));
    const waiting = await runToEnd(project);

    await forge.decideGate({ gateId: waiting.gates[0]!.id, action: "abandon" });

    expect(codeHost.pullRequests.map((p) => p.state)).toEqual(["closed"]);
  });

  it("works on an Approved Run", async () => {
    const { project } = await projectWithRemote();
    const approved = await approvedRun(project);

    expect((await forge.abandonRun(approved.id)).state).toBe("abandoned");
    expect(codeHost.pullRequests.map((p) => p.state)).toEqual(["closed"]);
  });

  it("works on a Run with no pull request yet", async () => {
    const { project } = await projectWithRemote();
    runner.use(() => ({ status: "failed", error: "claude crashed" }));
    const escalated = await runToEnd(project);

    expect((await forge.abandonRun(escalated.id)).state).toBe("abandoned");
    expect(codeHost.pullRequests).toEqual([]);
  });

  it("works while the Developer is still running, and the Run never reaches a pull request", async () => {
    const { project, remote } = await projectWithRemote();
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    let started!: () => void;
    const inStep = new Promise<void>((r) => (started = r));
    runner.use(async (step) => {
      started();
      await hold;
      developerCommits(step);
    });
    const { id } = await forge.startRun({ projectId: project.id, task: "Slow work." });
    await inStep;

    const abandoned = await forge.abandonRun(id);
    release();
    await forge.whenIdle();

    expect(abandoned.state).toBe("abandoned");
    const run = await forge.getRun(id);
    expect(run.state).toBe("abandoned");
    expect(run.gates).toEqual([]);
    expect(codeHost.pullRequests).toEqual([]);
    expect(git(remote.bare, "branch", "--list", run.branch!)).toBe("");
  });

  it("cannot abandon a Run that is already over", async () => {
    const { project } = await projectWithRemote();
    const approved = await approvedRun(project);
    codeHost.setState(1, "merged");
    await forge.checkPullRequests();

    await expect(forge.abandonRun(approved.id)).rejects.toThrow(/already merged/);
    await forge.abandonRun((await runToEnd(project)).id);
    const [abandoned] = await forge.listRuns({ state: "abandoned" });
    await expect(forge.abandonRun(abandoned!.id)).rejects.toThrow(/already abandoned/);
  });

  it("records a pull request merged on GitHub in the meantime as Merged instead", async () => {
    const { project } = await projectWithRemote();
    const approved = await approvedRun(project);
    codeHost.setState(1, "merged");

    const run = await forge.abandonRun(approved.id);

    expect(run.state).toBe("merged");
  });

  it("stays as it was when the pull request cannot be closed, so the human can try again", async () => {
    const { project } = await projectWithRemote();
    const approved = await approvedRun(project);
    codeHost.failStateReads("gh is down");

    await expect(forge.abandonRun(approved.id)).rejects.toThrow(/gh is down/);
    expect((await forge.getRun(approved.id)).state).toBe("approved");
  });
});

describe("detecting a merge or close", () => {
  it("moves Approved Runs to Merged or Closed, and leaves the others alone", async () => {
    const { project } = await projectWithRemote();
    await forge.setMaxConcurrentRuns(project.id, 4);
    const merged = await approvedRun(project);
    const closed = await approvedRun(project);
    const open = await approvedRun(project);
    runner.use(() => {});
    const waiting = await runToEnd(project);
    codeHost.setState(1, "merged");
    codeHost.setState(2, "closed");

    await forge.checkPullRequests();

    expect((await forge.getRun(merged.id)).state).toBe("merged");
    expect((await forge.getRun(closed.id)).state).toBe("closed");
    expect((await forge.getRun(open.id)).state).toBe("approved");
    expect((await forge.getRun(waiting.id)).state).toBe("waiting");
  });

  it("keeps going when one pull request cannot be read", async () => {
    const { project } = await projectWithRemote();
    const first = await approvedRun(project);
    const second = await approvedRun(project);
    codeHost.setState(2, "merged");
    codeHost.failStateReads("rate limited");

    await expect(forge.checkPullRequests()).resolves.toBeUndefined();
    expect((await forge.getRun(first.id)).state).toBe("approved");
    expect((await forge.getRun(second.id)).state).toBe("approved");

    codeHost.failStateReads(null);
    await forge.checkPullRequests();
    expect((await forge.getRun(second.id)).state).toBe("merged");
  });
});

describe("waiting for the human's merge", () => {
  const mine = async (ids: number[]) => (await forge.listApprovedRuns()).filter((r) => ids.includes(r.id));

  it("lists every Approved Run of every Project with its pull request, and no other Run", async () => {
    const one = await projectWithRemote();
    const two = await projectWithRemote();
    const first = await approvedRun(one.project);
    const second = await approvedRun(two.project);
    runner.use(() => {});
    const waiting = await runToEnd(one.project);

    const listed = await mine([first.id, second.id, waiting.id]);

    expect(listed.map((r) => r.id).sort()).toEqual([first.id, second.id].sort());
    expect(listed.find((r) => r.id === first.id)).toMatchObject({
      title: first.title,
      projectName: one.project.name,
      prNumber: first.prNumber,
      prUrl: first.prUrl,
      state: "approved",
    });
    expect(listed.find((r) => r.id === second.id)).toMatchObject({ projectName: two.project.name, prUrl: second.prUrl });
  });

  it("drops a Run once its pull request is merged or closed, or the Run is abandoned", async () => {
    const { project } = await projectWithRemote();
    await forge.setMaxConcurrentRuns(project.id, 3);
    const merged = await approvedRun(project);
    const closed = await approvedRun(project);
    const abandoned = await approvedRun(project);
    const ids = [merged.id, closed.id, abandoned.id];
    expect(await mine(ids)).toHaveLength(3);

    codeHost.setState(merged.prNumber!, "merged");
    codeHost.setState(closed.prNumber!, "closed");
    await forge.checkPullRequests();
    await forge.abandonRun(abandoned.id);

    expect(await mine(ids)).toEqual([]);
  });
});

describe("archiving a Run", () => {
  const localBranches = (repo: TempRepo) => git(repo.path, "branch", "--list");
  const archivedApproved = async () => {
    const { project, repo } = await projectWithRemote();
    return { project, repo, approved: await approvedRun(project) };
  };

  it("removes the worktree and local branch of a merged Run, keeps its state, and leaves the remote branch", async () => {
    const { repo, approved } = await archivedApproved();
    expect(approved.archivedAt).toBeNull();
    expect(existsSync(approved.worktreePath!)).toBe(true);
    codeHost.setState(approved.prNumber!, "merged");

    await forge.checkPullRequests();

    const run = await forge.getRun(approved.id);
    expect(run.state).toBe("merged");
    expect(run.archivedAt).not.toBeNull();
    expect(existsSync(run.worktreePath!)).toBe(false);
    expect(localBranches(repo)).not.toContain(run.branch);
    expect(git(repo.path, "worktree", "list")).not.toContain(`run-${run.id}`);
    expect(codeHost.deletedBranches).toEqual([]);
    expect(run.gates).toMatchObject([{ kind: "final", decision: "approve" }]);
  });

  it("also deletes the remote branch of a pull request closed unmerged", async () => {
    const { project, approved } = await archivedApproved();
    codeHost.setState(approved.prNumber!, "closed");

    await forge.checkPullRequests();

    const run = await forge.getRun(approved.id);
    expect(run.state).toBe("closed");
    expect(run.archivedAt).not.toBeNull();
    expect(existsSync(run.worktreePath!)).toBe(false);
    expect(codeHost.deletedBranches).toEqual([{ owner: project.remoteOwner, repo: project.remoteName, branch: run.branch }]);
  });

  it("archives an abandoned Run and deletes its remote branch", async () => {
    const { project, repo } = await projectWithRemote();
    runner.use((step) => developerCommits(step));
    const waiting = await runToEnd(project);

    const run = await forge.abandonRun(waiting.id);

    expect(run.archivedAt).not.toBeNull();
    expect(localBranches(repo)).not.toContain(run.branch);
    expect(codeHost.deletedBranches.map((b) => b.branch)).toEqual([run.branch]);
  });

  it("deletes the remote branch of an abandoned Run with no pull request only when one was pushed", async () => {
    const { project, remote } = await projectWithRemote();
    runner.use(() => ({ status: "failed", error: "claude crashed" }));
    const never = await runToEnd(project);
    await forge.abandonRun(never.id);
    expect(codeHost.deletedBranches).toEqual([]);

    const pushed = await runToEnd(project);
    git(pushed.worktreePath!, "push", "-q", remote.bare, `HEAD:refs/heads/${pushed.branch}`);
    await forge.abandonRun(pushed.id);
    expect(codeHost.deletedBranches.map((b) => b.branch)).toEqual([pushed.branch]);
  });

  it("keeps the worktree of an Approved Run", async () => {
    const { repo, approved } = await archivedApproved();

    const run = await forge.getRun(approved.id);

    expect(run.state).toBe("approved");
    expect(run.archivedAt).toBeNull();
    expect(existsSync(run.worktreePath!)).toBe(true);
    expect(localBranches(repo)).toContain(run.branch);
  });

  it("counts a worktree that is already gone as done", async () => {
    const { repo, approved } = await archivedApproved();
    git(repo.path, "worktree", "remove", "--force", approved.worktreePath!);
    git(repo.path, "branch", "-D", approved.branch!);

    const run = await forge.abandonRun(approved.id);

    expect(run.state).toBe("abandoned");
    expect(run.archivedAt).not.toBeNull();
    expect(codeHost.deletedBranches.map((b) => b.branch)).toEqual([run.branch]);
  });

  it("archives anyway, and still removes the local files, when the remote branch cannot be deleted", async () => {
    const { approved } = await archivedApproved();
    codeHost.failBranchDeletion("gh is down");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const run = await forge.abandonRun(approved.id);

    expect(run.archivedAt).not.toBeNull();
    expect(existsSync(run.worktreePath!)).toBe(false);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("remote branch"), "gh is down");
    logged.mockRestore();
  });

  it("archives anyway, and logs it, when the local files cannot be removed", async () => {
    const { repo, approved } = await archivedApproved();
    // The worktree folder cannot be deleted from a read-only parent.
    chmodSync(dirname(approved.worktreePath!), 0o555);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const run = await forge.abandonRun(approved.id);
      expect(run.archivedAt).not.toBeNull();
      expect(logged).toHaveBeenCalledWith(expect.stringContaining("local files"), expect.anything());
      expect(codeHost.deletedBranches.map((b) => b.branch)).toEqual([run.branch]);
    } finally {
      chmodSync(dirname(approved.worktreePath!), 0o755);
      logged.mockRestore();
    }
    expect(repo.path).toBeTruthy();
  });

  it("never touches a folder that is not one of its Run folders", async () => {
    const { approved } = await archivedApproved();
    const stray = mkdtempSync(join(tmpdir(), "forgequor-stray-"));
    cleanups.push(() => rmSync(stray, { recursive: true, force: true }));
    await pool.query("UPDATE runs SET worktree_path = $2 WHERE id = $1", [approved.id, stray]);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await forge.abandonRun(approved.id);

    expect(existsSync(stray)).toBe(true);
    logged.mockRestore();
  });
});

/** A Developer that blocks until released, so Runs can be held in the Running state. */
function gatedDeveloper() {
  const waiters: Array<() => void> = [];
  const listeners: Array<{ n: number; resolve: () => void }> = [];
  runner.use(async (step) => {
    const released = new Promise<void>((r) => waiters.push(r));
    listeners.filter((l) => waiters.length >= l.n).forEach((l) => l.resolve());
    await released;
    developerCommits(step);
  });
  return {
    releaseAll: () => waiters.splice(0).forEach((r) => r()),
    /** Resolves once `n` Developers are blocked, signalled by the Runner itself rather than polled. */
    started: (n: number) =>
      waiters.length >= n ? Promise.resolve() : new Promise<void>((resolve) => listeners.push({ n, resolve })),
  };
}

describe("the concurrency limit and the queue", () => {
  it("queues a Run over the Project's limit and starts it when a slot frees up", async () => {
    const { project } = await projectWithRemote();
    const gate = gatedDeveloper();
    const a = await forge.startRun({ projectId: project.id, task: "A" });
    const b = await forge.startRun({ projectId: project.id, task: "B" });
    const c = await forge.startRun({ projectId: project.id, task: "C" });
    await gate.started(2);

    expect(a.state).toBe("running");
    expect(b.state).toBe("running");
    expect(c.state).toBe("queued");
    expect((await forge.getRun(c.id)).worktreePath).toBeNull();

    gate.releaseAll();
    await forge.whenIdle();
    expect((await forge.getRun(c.id)).state).toBe("queued");
    await forge.abandonRun(a.id);
    await gate.started(1);
    gate.releaseAll();
    await forge.whenIdle();

    expect((await forge.getRun(c.id)).state).toBe("waiting");
  });

  it.each([
    ["Approved", async (run: RunDetail) => void (await forge.decideGate({ gateId: run.gates[0]!.id, action: "approve" }))],
    ["Abandoned", async (run: RunDetail) => void (await forge.abandonRun(run.id))],
  ])("a Run becoming %s frees its slot and starts the next Queued Run", async (_name, free) => {
    const { project } = await projectWithRemote();
    await forge.setMaxConcurrentRuns(project.id, 1);
    runner.use((step) => developerCommits(step));
    const first = await runToEnd(project);
    runner.use(() => {});
    const next = await forge.startRun({ projectId: project.id, task: "Next" });
    await forge.whenIdle();
    expect((await forge.getRun(next.id)).state).toBe("queued");

    await free(first);
    await forge.whenIdle();

    expect((await forge.getRun(next.id)).state).toBe("waiting");
  });

  it("does not count Approved Runs: their pull request waits for the merge without holding the queue", async () => {
    const { project } = await projectWithRemote();
    await forge.setMaxConcurrentRuns(project.id, 1);
    await approvedRun(project);
    runner.use(() => {});

    const next = await runToEnd(project);

    expect(next.state).toBe("waiting");
  });

  it("starts Queued Runs in creation order", async () => {
    const { project } = await projectWithRemote();
    await forge.setMaxConcurrentRuns(project.id, 1);
    const first = await runToEnd(project);
    runner.use(() => {});
    const second = await forge.startRun({ projectId: project.id, task: "Second" });
    const third = await forge.startRun({ projectId: project.id, task: "Third" });

    await forge.abandonRun(first.id);
    await forge.whenIdle();

    expect((await forge.getRun(second.id)).state).toBe("waiting");
    expect((await forge.getRun(third.id)).state).toBe("queued");
  });

  it("does not count Queued Runs, and keeps each Project's slots apart", async () => {
    const one = await projectWithRemote();
    const two = await projectWithRemote();
    await forge.setMaxConcurrentRuns(one.project.id, 1);
    await runToEnd(one.project);

    const queued = await forge.startRun({ projectId: one.project.id, task: "Waits" });
    const other = await runToEnd(two.project);

    expect(queued.state).toBe("queued");
    expect(other.state).toBe("waiting");
  });

  it("can abandon a Queued Run, which never starts", async () => {
    const { project } = await projectWithRemote();
    await forge.setMaxConcurrentRuns(project.id, 1);
    const first = await runToEnd(project);
    const queued = await forge.startRun({ projectId: project.id, task: "Never" });

    expect((await forge.abandonRun(queued.id)).state).toBe("abandoned");
    await forge.abandonRun(first.id);
    await forge.whenIdle();

    expect((await forge.getRun(queued.id)).state).toBe("abandoned");
    expect((await forge.getRun(queued.id)).attempts).toEqual([]);
  });

  it("starts Queued Runs when the limit is raised, and rejects a limit below 1", async () => {
    const { project } = await projectWithRemote();
    await forge.setMaxConcurrentRuns(project.id, 1);
    await runToEnd(project);
    const queued = await forge.startRun({ projectId: project.id, task: "Later" });

    const saved = await forge.setMaxConcurrentRuns(project.id, 2);
    await forge.whenIdle();

    expect(saved.maxConcurrentRuns).toBe(2);
    expect((await forge.getRun(queued.id)).state).toBe("waiting");
    await expect(forge.setMaxConcurrentRuns(project.id, 0)).rejects.toThrow(/at least 1/);
    await expect(forge.setMaxConcurrentRuns(project.id, 1.5)).rejects.toThrow(/at least 1/);
  });

  it("never starts more Runs than the limit when many are created at once", async () => {
    const { project } = await projectWithRemote();
    const gate = gatedDeveloper();

    await Promise.all([1, 2, 3, 4, 5].map((n) => forge.startRun({ projectId: project.id, task: `Run ${n}` })));
    await gate.started(2);

    expect((await forge.listRuns({ projectId: project.id, state: "running" })).length).toBe(2);
    // Runs of one Project preparing their worktrees together must not trip over git's locks.
    expect((await forge.listOpenGates()).filter((g) => g.projectName === project.name)).toEqual([]);
    expect((await forge.listRuns({ projectId: project.id, state: "queued" })).length).toBe(3);
    gate.releaseAll();
    await forge.whenIdle();
  });
});

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** A Developer that waits to be cancelled, like a Runner whose process gets killed. */
const waitsForCancel = (onCancel: () => void = () => {}) => async (step: { signal?: AbortSignal }) => {
  await new Promise<void>((r) => (step.signal!.aborted ? r() : step.signal!.addEventListener("abort", () => r(), { once: true })));
  onCancel();
  return { status: "failed" as const, error: "cancelled" };
};

describe("a Runner whose Quota is exhausted", () => {
  const RESET = new Date("2030-01-01T12:00:00Z");

  it("pauses the Run with the reset time, then restarts the Step once the reset has passed", async () => {
    const { project } = await projectWithRemote();
    fakeNow = new Date("2030-01-01T10:00:00Z");
    runner.use(() => ({ status: "quota_exhausted", resetsAt: RESET }));
    const started = await forge.startRun({ projectId: project.id, task: "Do the thing." });
    await forge.whenIdle();

    const paused = await forge.getRun(started.id);
    expect(paused.state).toBe("paused");
    expect(paused.resumeAt).toEqual(RESET);
    expect(paused.gates).toEqual([]);
    expect(paused.attempts).toMatchObject([{ step: "developer", attempt: 1, status: "quota_exhausted", quotaResetsAt: RESET }]);

    await forge.resumePausedRuns();
    await forge.whenIdle();
    expect((await forge.getRun(started.id)).state).toBe("paused");
    expect(runner.steps).toHaveLength(1);

    fakeNow = new Date("2030-01-01T12:00:01Z");
    runner.use(() => {});
    await forge.resumePausedRuns();
    await forge.whenIdle();

    const resumed = await forge.getRun(started.id);
    expect(resumed.state).toBe("waiting");
    expect(resumed.resumeAt).toBeNull();
    expect(runner.steps).toHaveLength(2);
    expect(runner.steps[1]!.cwd).toBe(resumed.worktreePath);
    expect(resumed.gates).toMatchObject([{ kind: "final" }]);
  });

  it("tries again after a while when the Runner did not say when the Quota comes back", async () => {
    const { project } = await projectWithRemote();
    fakeNow = new Date("2030-01-01T10:00:00Z");
    runner.use(() => ({ status: "quota_exhausted", resetsAt: null }));
    const started = await forge.startRun({ projectId: project.id, task: "Do the thing." });
    await forge.whenIdle();

    const paused = await forge.getRun(started.id);
    expect(paused.state).toBe("paused");
    expect(paused.resumeAt!.getTime()).toBeGreaterThan(fakeNow.getTime());
    expect(paused.resumeAt!.getTime() - fakeNow.getTime()).toBeLessThanOrEqual(60 * 60 * 1000);
  });

  it("restarts the Step it was in, with the failed Check's output, not the first one", async () => {
    const { project } = await projectWithRemote();
    await forge.setChecks(project.id, ["test -f jump.txt || { echo missing-jump >&2; exit 1; }"]);
    fakeNow = new Date("2030-01-01T10:00:00Z");
    runner.use(() => (runner.steps.length === 2 ? { status: "quota_exhausted", resetsAt: RESET } : undefined));
    const started = await forge.startRun({ projectId: project.id, task: "Do the thing." });
    await forge.whenIdle();
    expect((await forge.getRun(started.id)).state).toBe("paused");

    fakeNow = new Date("2030-01-01T12:00:01Z");
    runner.use((step) => void writeFileSync(join(step.cwd, "jump.txt"), "jump\n"));
    await forge.resumePausedRuns();
    await forge.whenIdle();

    const run = await forge.getRun(started.id);
    expect(runner.steps[2]!.prompt).toContain("missing-jump");
    expect(run.attempts.map((a) => [a.attempt, a.status])).toEqual([
      [1, "succeeded"],
      [2, "quota_exhausted"],
      [2, "succeeded"],
    ]);
  });

  it("keeps its Project slot while Paused", async () => {
    const { project } = await projectWithRemote();
    await forge.setMaxConcurrentRuns(project.id, 1);
    runner.use(() => ({ status: "quota_exhausted", resetsAt: RESET }));
    const paused = await forge.startRun({ projectId: project.id, task: "First" });
    const queued = await forge.startRun({ projectId: project.id, task: "Second" });
    await forge.whenIdle();

    expect((await forge.getRun(paused.id)).state).toBe("paused");
    expect((await forge.getRun(queued.id)).state).toBe("queued");
  });

  it("can be abandoned while Paused, and then never resumes", async () => {
    const { project } = await projectWithRemote();
    fakeNow = new Date("2030-01-01T10:00:00Z");
    runner.use(() => ({ status: "quota_exhausted", resetsAt: RESET }));
    const started = await forge.startRun({ projectId: project.id, task: "Do the thing." });
    await forge.whenIdle();
    await forge.abandonRun(started.id);

    fakeNow = new Date("2030-01-02T00:00:00Z");
    await forge.resumePausedRuns();
    await forge.whenIdle();

    expect((await forge.getRun(started.id)).state).toBe("abandoned");
    expect(runner.steps).toHaveLength(1);
  });
});

describe("a Developer that fails or takes too long", () => {
  it("opens an Escalation with the Runner's error", async () => {
    const { project } = await projectWithRemote();
    runner.use(() => ({ status: "failed", error: "claude exited with code 1: out of memory" }));

    const run = await runToEnd(project);

    expect(run.state).toBe("waiting");
    expect(run.gates).toMatchObject([{ kind: "escalation", actions: ["abandon"], evidence: "claude exited with code 1: out of memory" }]);
  });

  it("kills a Step that runs past the timeout and opens an Escalation saying so", async () => {
    const { project } = await projectWithRemote();
    const patient = forgeWith({ stepTimeoutMs: 150 });
    let cancelled = false;
    runner.use(waitsForCancel(() => (cancelled = true)));

    const started = await patient.startRun({ projectId: project.id, task: "Takes forever." });
    await patient.whenIdle();

    const run = await patient.getRun(started.id);
    expect(cancelled).toBe(true);
    expect(run.state).toBe("waiting");
    expect(run.gates).toMatchObject([{ kind: "escalation", actions: ["abandon"], reason: expect.stringMatching(/timed out/i) }]);
  });
});

describe("killing what a Run started", () => {
  const pidFile = () => join(worktrees, `pids-${++counter}.txt`);
  const pidsIn = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map(Number) : []);
  /** A Check that leaves a background process behind, like a build tool's child. */
  const checkWithChild = (file: string) => `sleep 60 & echo $! >> ${file}; wait`;

  it("ends a timed out Check's whole process group", async () => {
    const { project } = await projectWithRemote();
    const file = pidFile();
    await forge.setChecks(project.id, [checkWithChild(file)]);
    const quick = forgeWith({ checkTimeoutMs: 300 });

    const started = await quick.startRun({ projectId: project.id, task: "Do the thing." });
    await quick.whenIdle();

    const run = await quick.getRun(started.id);
    expect(run.gates).toMatchObject([{ kind: "escalation", reason: expect.stringMatching(/Check still fails/) }]);
    expect(run.checks.every((c) => c.exitStatus === null)).toBe(true);
    const pids = pidsIn(file);
    expect(pids).toHaveLength(3);
    for (const pid of pids) await eventually(() => !isAlive(pid));
  });

  it("kills the Developer as soon as the Run is abandoned", async () => {
    const { project } = await projectWithRemote();
    let cancelled!: () => void;
    const wasCancelled = new Promise<void>((r) => (cancelled = r));
    let started!: () => void;
    const inStep = new Promise<void>((r) => (started = r));
    const wait = waitsForCancel(cancelled);
    runner.use((step) => {
      started();
      return wait(step);
    });
    const { id } = await forge.startRun({ projectId: project.id, task: "Slow work." });
    await inStep;

    await forge.abandonRun(id);

    await wasCancelled;
    await forge.whenIdle();
    const run = await forge.getRun(id);
    expect(run.state).toBe("abandoned");
    expect(run.gates).toEqual([]);
  });

  it("kills a running Check, and everything it started, when the Run is abandoned", async () => {
    const { project } = await projectWithRemote();
    const file = pidFile();
    await forge.setChecks(project.id, [checkWithChild(file)]);
    const { id } = await forge.startRun({ projectId: project.id, task: "Do the thing." });
    const pid = await eventually(() => pidsIn(file)[0]);
    expect(isAlive(pid)).toBe(true);

    await forge.abandonRun(id);

    await eventually(() => !isAlive(pid));
    await forge.whenIdle();
    const run = await forge.getRun(id);
    expect(run.state).toBe("abandoned");
    expect(run.checks).toEqual([]);
    expect(runner.steps).toHaveLength(1);
  });
});

describe("after Forgequor restarts", () => {
  /** What a crash leaves behind: a Run recorded in `state`, with whatever the Step had written so far. */
  async function crashedRun(project: Project, state: string, interruptedStep = false): Promise<number> {
    const { rows } = await pool.query(
      "INSERT INTO runs (project_id, title, task, state) VALUES ($1, 'Crashed', 'Finish the job.', $2) RETURNING id",
      [project.id, state],
    );
    if (interruptedStep) {
      await pool.query("INSERT INTO step_attempts (run_id, step, attempt, runner, status) VALUES ($1, 'developer', 1, 'claude', 'running')", [
        rows[0].id,
      ]);
    }
    return Number(rows[0].id);
  }

  it("restarts the current Step of every Running Run, keeping a note of the interrupted attempt", async () => {
    const { project } = await projectWithRemote();
    const id = await crashedRun(project, "running", true);
    const restarted = forgeWith({});

    await restarted.recoverAfterRestart();
    await restarted.whenIdle();

    const run = await restarted.getRun(id);
    expect(run.state).toBe("waiting");
    expect(run.attempts.map((a) => a.status)).toEqual(["failed", "succeeded"]);
    expect(run.attempts[0]!.error).toMatch(/restart/i);
    expect(run.gates).toMatchObject([{ kind: "final" }]);
  });

  it("starts the Queued Runs that fit the free slots", async () => {
    const { project } = await projectWithRemote();
    const first = await crashedRun(project, "queued");
    const second = await crashedRun(project, "queued");
    const third = await crashedRun(project, "queued");
    const restarted = forgeWith({});

    await restarted.recoverAfterRestart();
    await restarted.whenIdle();

    expect((await restarted.getRun(first)).state).toBe("waiting");
    expect((await restarted.getRun(second)).state).toBe("waiting");
    expect((await restarted.getRun(third)).state).toBe("queued");
  });

  it("follows the pull request of Approved Runs again", async () => {
    const { project } = await projectWithRemote();
    const approved = await approvedRun(project);
    codeHost.setState(approved.prNumber!, "merged");
    const restarted = forgeWith({});

    await restarted.recoverAfterRestart();

    expect((await restarted.getRun(approved.id)).state).toBe("merged");
  });

  it("does not open a second pull request or repeat the Review Brief for a Run that got that far", async () => {
    const { project } = await projectWithRemote();
    const id = await crashedRun(project, "running");
    await pool.query("INSERT INTO step_attempts (run_id, step, attempt, runner, status) VALUES ($1, 'developer', 1, 'claude', 'succeeded')", [id]);
    await pool.query("UPDATE runs SET pr_number = 1, pr_url = 'https://github.com/acme/game/pull/1', brief_posted = true WHERE id = $1", [id]);
    codeHost.pullRequests.push({
      owner: "acme", repo: "game", base: "main", head: "x", title: "Crashed", body: "", number: 1, url: "https://github.com/acme/game/pull/1",
      comments: ["The Review Brief."], state: "open",
    });
    const restarted = forgeWith({});

    await restarted.recoverAfterRestart();
    await restarted.whenIdle();

    expect(codeHost.pullRequests).toHaveLength(1);
    expect(codeHost.pullRequests[0]!.comments).toEqual(["The Review Brief."]);
    expect(runner.steps).toHaveLength(0);
    expect((await restarted.getRun(id)).gates).toMatchObject([{ kind: "final" }]);
  });

  it("leaves Waiting and Paused Runs as they are", async () => {
    const { project } = await projectWithRemote();
    const waiting = await runToEnd(project);
    const paused = await crashedRun(project, "paused");
    const restarted = forgeWith({});

    await restarted.recoverAfterRestart();
    await restarted.whenIdle();

    expect((await restarted.getRun(waiting.id)).state).toBe("waiting");
    expect((await restarted.getRun(paused)).state).toBe("paused");
    expect(runner.steps).toHaveLength(1);
  });
});

describe("following a Run live", () => {
  it("delivers the running Step's events as they happen, before the Step ends", async () => {
    const { project } = await projectWithRemote();
    const updates: RunUpdate[] = [];
    const unsubscribe = forge.subscribe((u) => updates.push(u));
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    runner.use(async (_step, emit) => {
      emit({ kind: "text", summary: "Reading the player script", raw: "{}" });
      emit({ kind: "tool", summary: "Edit player.gd", raw: "{}" });
      await held;
    });

    const run = await forge.startRun({ projectId: project.id, task: "Make the player jump." });
    await until(() => expect(updates.filter((u) => u.type === "progress")).toHaveLength(2));
    expect(await forge.getRun(run.id)).toMatchObject({ state: "running" });
    expect(updates.filter((u) => u.type === "progress")).toMatchObject([
      { runId: run.id, kind: "text", summary: "Reading the player script" },
      { runId: run.id, kind: "tool", summary: "Edit player.gd" },
    ]);

    release();
    await forge.whenIdle();
    unsubscribe();
  });

  it("announces every change of the Run, up to its waiting at the final Gate", async () => {
    const { project } = await projectWithRemote();
    const seen: string[] = [];
    // Read the Run's state in the order the changes were announced.
    let reading: Promise<unknown> = Promise.resolve();
    const unsubscribe = forge.subscribe((u) => {
      if (u.type === "changed") reading = reading.then(() => forge.getRun(u.runId)).then((r) => void seen.push(r.state));
    });

    const run = await forge.startRun({ projectId: project.id, task: "Make the player jump." });
    await forge.whenIdle();
    await until(() => expect(seen.at(-1)).toBe("waiting"));
    expect(seen).toContain("running");
    expect(seen.indexOf("running")).toBeLessThan(seen.indexOf("waiting"));

    await forge.abandonRun(run.id);
    await until(() => expect(seen.at(-1)).toBe("abandoned"));
    unsubscribe();
  });

  it("stops delivering to a subscriber that unsubscribed", async () => {
    const { project } = await projectWithRemote();
    const updates: RunUpdate[] = [];
    forge.subscribe((u) => updates.push(u))();

    await forge.startRun({ projectId: project.id, task: "Make the player jump." });
    await forge.whenIdle();
    expect(updates).toEqual([]);
  });
});

describe("a Project's setup commands", () => {
  it("run in the new worktree, in order, before the Developer", async () => {
    const { project } = await projectWithRemote();
    await forge.setSetup(project.id, ["echo one > setup.log", "echo two >> setup.log"]);
    runner.use((step) => {
      writeFileSync(join(step.cwd, "seen-by-developer.txt"), readFileSync(join(step.cwd, "setup.log"), "utf8"));
    });

    const run = await runToEnd(project);

    expect(run.state).toBe("waiting");
    expect(run.gates).toMatchObject([{ kind: "final" }]);
    expect(readFileSync(join(run.worktreePath!, "seen-by-developer.txt"), "utf8")).toBe("one\ntwo\n");
  });

  it("open an Escalation with their output when one fails, and the Developer never starts", async () => {
    const { project, remote } = await projectWithRemote();
    await forge.setSetup(project.id, ["echo installing", "echo no network >&2; exit 4", "touch third-ran"]);

    const run = await runToEnd(project);

    expect(runner.steps).toHaveLength(0);
    expect(run.state).toBe("waiting");
    expect(run.gates).toMatchObject([
      { kind: "escalation", actions: ["abandon"], evidence: expect.stringContaining("no network") },
    ]);
    expect(run.gates[0]!.evidence).toContain("status 4");
    expect(existsSync(join(run.worktreePath!, "third-ran"))).toBe(false);
    expect(codeHost.pullRequests).toHaveLength(0);
    expect(git(remote.bare, "branch", "--list", run.branch!)).toBe("");
  });

  it("are not run again when a Run restarts its Developer after a Quota pause", async () => {
    const { project } = await projectWithRemote();
    await forge.setSetup(project.id, ["echo x >> setup-count.txt"]);
    let calls = 0;
    runner.use((step) => {
      if (++calls === 1) return { status: "quota_exhausted", resetsAt: new Date(Date.now() + 1000) };
      writeFileSync(join(step.cwd, "ok.txt"), "ok");
    });
    const started = await forge.startRun({ projectId: project.id, task: "Do it." });
    await forge.whenIdle();
    fakeNow = new Date(Date.now() + 3600_000);
    await forge.resumePausedRuns();
    await forge.whenIdle();

    const run = await forge.getRun(started.id);
    expect(run.state).toBe("waiting");
    expect(readFileSync(join(run.worktreePath!, "setup-count.txt"), "utf8")).toBe("x\n");
  });

  it("can be edited, and blank lines are dropped", async () => {
    const { project } = await projectWithRemote();

    expect((await forge.setSetup(project.id, ["npm ci", " ", "scripts/link-skills.sh"])).setup).toEqual(["npm ci", "scripts/link-skills.sh"]);
    expect((await forge.listProjects()).find((p) => p.id === project.id)?.setup).toEqual(["npm ci", "scripts/link-skills.sh"]);
  });
});

describe("a developer Run cut short in the middle of a Feedback Iteration", () => {
  /** A Developer that commits a new file per call, so each Iteration has something to commit. */
  let commits = 0;
  const commitsNewFile = (brief: string) => (step: { cwd: string }) => {
    writeFileSync(join(step.cwd, `work-${++commits}.txt`), "x\n");
    git(step.cwd, "add", ".");
    git(step.cwd, "commit", "-q", "-m", "feat: work");
    writeFileSync(join(step.cwd, BRIEF), brief);
  };
  /** A developer Run rejected once with Feedback; its Developer is about to work on Iteration 2. */
  async function rejectedRun(project: Project) {
    runner.use(commitsNewFile("Brief.\n"));
    const first = await forge.startRun({ projectId: project.id, task: "Make the player jump." });
    await forge.whenIdle();
    const waiting = await forge.getRun(first.id);
    return { id: first.id, gateId: waiting.gates[0]!.id };
  }

  it("resumes Iteration 2 after a Quota pause, with the Feedback, and reopens the final Gate", async () => {
    const { project } = await projectWithRemote();
    const { id, gateId } = await rejectedRun(project);
    fakeNow = new Date("2030-01-01T10:00:00Z");
    runner.use(() => ({ status: "quota_exhausted", resetsAt: new Date("2030-01-01T12:00:00Z") }));

    await forge.decideGate({ gateId, action: "reject", feedback: "Jump higher." });
    await forge.whenIdle();
    const paused = await forge.getRun(id);
    expect(paused).toMatchObject({ state: "paused", iteration: 2 });

    fakeNow = new Date("2030-01-01T12:00:01Z");
    runner.steps.length = 0;
    runner.use(commitsNewFile("Brief 2.\n"));
    await forge.resumePausedRuns();
    await forge.whenIdle();

    const run = await forge.getRun(id);
    expect(run).toMatchObject({ state: "waiting", iteration: 2 });
    expect(runner.steps).toHaveLength(1);
    expect(runner.steps[0]!.prompt).toContain("Jump higher.");
    expect(run.iterations).toHaveLength(2);
    expect(run.attempts.filter((a) => a.iteration === 2).map((a) => a.status)).toEqual(["quota_exhausted", "succeeded"]);
    expect(run.gates).toMatchObject([{ decision: "reject" }, { kind: "final", decision: null }]);
    expect(codeHost.pullRequests).toHaveLength(1);
    expect(codeHost.pullRequests[0]!.comments).toEqual(["Brief.\n", "Brief 2.\n"]);
  });

  it("resumes Iteration 2 after a restart of Forgequor, with the Feedback, on the same pull request", async () => {
    const { project } = await projectWithRemote();
    const { id, gateId } = await rejectedRun(project);
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    let inStep!: () => void;
    const started = new Promise<void>((r) => (inStep = r));
    runner.use(async () => {
      inStep();
      await hold;
      return { status: "failed", error: "the old process is gone" };
    });

    await forge.decideGate({ gateId, action: "reject", feedback: "Jump higher." });
    await started;
    // The process dies here: a new Forgequor starts and recovers what was Running.
    runner.steps.length = 0;
    runner.use(commitsNewFile("Brief 2.\n"));
    const restarted = forgeWith({});
    await restarted.recoverAfterRestart();
    await restarted.whenIdle();

    const run = await restarted.getRun(id);
    expect(run).toMatchObject({ state: "waiting", iteration: 2 });
    expect(runner.steps).toHaveLength(1);
    expect(runner.steps[0]!.prompt).toContain("Jump higher.");
    expect(run.attempts.filter((a) => a.iteration === 2).map((a) => a.status)).toEqual(["failed", "succeeded"]);
    expect(run.gates).toMatchObject([{ decision: "reject" }, { kind: "final", decision: null }]);
    expect(codeHost.pullRequests).toHaveLength(1);
    release();
    await forge.whenIdle();
  });
});

describe("a rejection racing an abandon", () => {
  it.each([
    ["the rejection first", true],
    ["the abandon first", false],
  ])("leaves the Run Abandoned, with nothing running and no Gate open, with %s", async (_name, rejectFirst) => {
    const { project } = await projectWithRemote();
    runner.use((step) => developerCommits(step, "Brief.\n"));
    const first = await forge.startRun({ projectId: project.id, task: "Make the player jump." });
    await forge.whenIdle();
    const gateId = (await forge.getRun(first.id)).gates[0]!.id;
    let signal: AbortSignal | undefined;
    runner.use(async (step) => {
      signal = step.signal;
      await new Promise((r) => setTimeout(r, 50));
    });
    const reject = () => forge.decideGate({ gateId, action: "reject", feedback: "Again." });
    const abandon = () => forge.abandonRun(first.id);

    const results = await Promise.allSettled(rejectFirst ? [reject(), abandon()] : [abandon(), reject()]);
    await forge.whenIdle();

    // Whichever loses is refused cleanly (a Gate error), never aborted by the database: the two lock the Run and Gate rows in the same order.
    for (const r of results) {
      if (r.status === "rejected") expect((r.reason as { code?: string }).code).toBeUndefined();
    }

    const run = await forge.getRun(first.id);
    expect(run.state).toBe("abandoned");
    expect((await forge.listOpenGates()).map((g) => g.runId)).not.toContain(first.id);
    expect(codeHost.pullRequests[0]!.state).toBe("closed");
    // Whatever Developer the rejection got to start was told to stop.
    if (signal) expect(signal.aborted).toBe(true);
  });
});

describe("the Consumption of each attempt (sc-01)", () => {
  const used = { inputTokens: 4, outputTokens: 47, cacheWriteTokens: 1200, cacheReadTokens: 1000, costUsd: null, partial: true };

  it("stores what an attempt used, even one that failed, and shows it in the Run detail", async () => {
    const { project } = await projectWithRemote();
    runner.use(() => ({ status: "failed", error: "claude was killed by SIGTERM", consumption: used }));

    const run = await runToEnd(project);

    expect(run.attempts).toMatchObject([{ status: "failed", consumption: used }]);
  });

  it("shows no Consumption for an attempt whose Runner had nothing to count", async () => {
    const { project } = await projectWithRemote();

    const run = await runToEnd(project);

    expect(run.attempts).toMatchObject([{ status: "succeeded", consumption: null }]);
  });

  it("counts the attempts recorded before, once, from their logs", async () => {
    const { project } = await projectWithRemote();
    const run = await runToEnd(project);
    const line = (o: unknown) => JSON.stringify(o);
    const claudeLog = [
      line({ type: "system", subtype: "init" }),
      line({ type: "result", is_error: false, result: "ok", usage: { input_tokens: 2, output_tokens: 10, cache_creation_input_tokens: 30, cache_read_input_tokens: 400 }, total_cost_usd: 0.25 }),
    ].join("\n");
    const codexLog = line({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 60, output_tokens: 5 } });
    const old = async (runnerName: string, log: string) =>
      (
        await pool.query(
          `INSERT INTO step_attempts (run_id, iteration, step, attempt, runner, status, ended_at, event_log)
           VALUES ($1, 1, 'developer', 9, $2, 'succeeded', now(), $3) RETURNING id`,
          [run.id, runnerName, log],
        )
      ).rows[0].id;
    const ids = [await old("claude", claudeLog), await old("codex", codexLog), await old("claude", "not json")].map(Number);

    // Other tests' attempts closed outside a Step (restart recovery) may be read too: at least these three.
    expect(await backfillConsumption(pool)).toBeGreaterThanOrEqual(3);
    expect(await backfillConsumption(pool)).toBe(0);

    const after = (await forge.getRun(run.id)).attempts.filter((a) => ids.includes(a.id));
    expect(after.map((a) => a.consumption)).toEqual([
      { inputTokens: 2, outputTokens: 10, cacheWriteTokens: 30, cacheReadTokens: 400, costUsd: 0.25, partial: false },
      { inputTokens: 40, outputTokens: 5, cacheWriteTokens: 0, cacheReadTokens: 60, costUsd: null, partial: false },
      null,
    ]);
  });
});
