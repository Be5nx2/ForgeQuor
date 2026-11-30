import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createForge, type Forge, type Project } from "../../src/forge/forge.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeRunner } from "../harness/fake-runner.js";
import { createRepoWithBareRemote, git, type TempRemote, type TempRepo } from "../harness/git.js";

/**
 * What New Run and the Workflows page read (pol-09): answered from the clone as last fetched, with no call to the remote,
 * kept fresh by `refreshProject` in the background; and the Project's main branch as a setting.
 */

let pool: pg.Pool;
let drop: () => Promise<void>;
let worktrees: string;
let forge: Forge;
let clock = new Date("2026-11-30T12:00:00Z");
const runner = createFakeRunner();
const codeHost = createFakeCodeHost();
const cleanups: Array<() => void> = [];
let counter = 0;

const HOTFIX = "name: hotfix\ninputs: [task]\nsteps:\n  - id: developer\n    type: agent\n    agent: developer\n";

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  pool = db.pool;
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-reads-"));
  forge = createForge({ pool, runner, codeHost, worktreesRoot: worktrees, now: () => clock });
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
  cleanups.splice(0).forEach((c) => c());
});

async function project(): Promise<{ project: Project; repo: TempRepo; remote: TempRemote }> {
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/reads-${++counter}.git` });
  cleanups.push(repo.cleanup, remote.cleanup);
  const registered = await forge.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  return { project: registered, repo, remote };
}

/** Points `origin` somewhere that does not exist: any call to the remote now fails. */
const cutRemote = (repo: TempRepo) => git(repo.path, "remote", "set-url", "origin", join(repo.path, "nowhere"));
const sha = (repo: TempRepo, ref: string) => git(repo.path, "rev-parse", ref);

describe("what New Run reads", () => {
  it("answers the branches, the Workflows and the art from the clone, without the remote", async () => {
    const { project: p, repo, remote } = await project();
    remote.advance("forgequor/workflows/hotfix.yaml", HOTFIX);
    await forge.refreshProject(p.id);
    cutRemote(repo);

    const branches = await forge.listBranches(p.id);
    const { workflows, problem } = await forge.listWorkflows(p.id);
    const art = await forge.artInfo(p.id);

    expect(branches).toEqual({ default: "main", branches: ["main"] });
    expect(workflows.map((w) => w.name)).toContain("hotfix");
    expect(problem).toBeNull();
    expect(art.present).toBe(false);
  });

  it("reads the remote as last fetched: a push shows only after a refresh", async () => {
    const { project: p, remote } = await project();
    remote.advance("forgequor/workflows/hotfix.yaml", HOTFIX);

    expect((await forge.listWorkflows(p.id)).workflows.map((w) => w.name)).not.toContain("hotfix");
    expect(await forge.refreshProject(p.id)).toEqual({ changed: true });
    expect((await forge.listWorkflows(p.id)).workflows.map((w) => w.name)).toContain("hotfix");
  });
});

describe("refreshing a Project in the background", () => {
  it("fetches at most once a minute per Project, and says when nothing changed", async () => {
    const { project: p, repo, remote } = await project();
    clock = new Date("2026-11-30T12:00:00Z");
    expect(await forge.refreshProject(p.id)).toEqual({ changed: false });
    remote.advance("later.txt", "pushed\n");

    clock = new Date("2026-11-30T12:00:59Z");
    expect(await forge.refreshProject(p.id)).toEqual({ changed: false });
    const before = sha(repo, "origin/main");

    clock = new Date("2026-11-30T12:01:01Z");
    expect(await forge.refreshProject(p.id)).toEqual({ changed: true });
    expect(sha(repo, "origin/main")).not.toBe(before);
  });

  it("runs one refresh at a time per Project: callers at once share it", async () => {
    const { project: p, remote } = await project();
    clock = new Date("2026-11-30T13:00:00Z");
    remote.advance("later.txt", "pushed\n");

    const answers = await Promise.all([forge.refreshProject(p.id), forge.refreshProject(p.id)]);

    expect(answers).toEqual([{ changed: true }, { changed: true }]);
  });

  it("learns the remote's new branches, and fetches only the main branch and the Base branch", async () => {
    const { project: p, repo, remote } = await project();
    clock = new Date("2026-11-30T14:00:00Z");
    remote.createBranch("integration");
    remote.createBranch("other");

    expect(await forge.refreshProject(p.id, "integration")).toEqual({ changed: true });

    expect((await forge.listBranches(p.id)).branches).toEqual(["main", "integration", "other"]);
    expect(git(repo.path, "for-each-ref", "--format=%(refname:short)", "refs/remotes/origin").split("\n")).not.toContain("origin/other");
    expect(sha(repo, "origin/integration")).toBe(sha(repo, "origin/main"));
  });

  it("says the remote could not be reached instead of throwing, and tries again at the next call", async () => {
    const { project: p, repo, remote } = await project();
    clock = new Date("2026-11-30T15:00:00Z");
    const url = git(repo.path, "remote", "get-url", "origin");
    cutRemote(repo);

    expect(await forge.refreshProject(p.id)).toEqual({ changed: false, problem: expect.stringContaining("could not be reached") });
    git(repo.path, "remote", "set-url", "origin", url);
    remote.advance("later.txt", "pushed\n");
    expect(await forge.refreshProject(p.id)).toEqual({ changed: true });
  });

  it("stops offering a branch deleted on the remote", async () => {
    const { project: p, repo, remote } = await project();
    clock = new Date("2026-11-30T16:00:00Z");
    remote.createBranch("gone");
    await forge.refreshProject(p.id, "gone");
    expect((await forge.listBranches(p.id)).branches).toContain("gone");
    git(remote.bare, "branch", "-D", "gone");

    clock = new Date("2026-11-30T16:01:01Z");
    expect(await forge.refreshProject(p.id)).toEqual({ changed: true });
    expect((await forge.listBranches(p.id)).branches).toEqual(["main"]);
    expect(git(repo.path, "for-each-ref", "--format=%(refname:short)", "refs/remotes/origin")).not.toContain("gone");
  });
});

describe("starting a Run", () => {
  it("fetches its Base branch only, and starts from it as it is on the remote now", async () => {
    const { project: p, repo, remote } = await project();
    remote.createBranch("other");
    await forge.refreshProject(p.id, "other");
    remote.advance("now.txt", "on main\n");
    remote.advance("elsewhere.txt", "on other\n", { branch: "other" });
    const otherBefore = sha(repo, "origin/other");

    const started = await forge.startRun({ projectId: p.id, task: "Do it." });
    await forge.whenIdle();
    const run = await forge.getRun(started.id);

    expect(git(run.worktreePath!, "ls-files")).toContain("now.txt");
    expect(sha(repo, "origin/other")).toBe(otherBefore);
  });
});

describe("a Base branch name", () => {
  it("is refused before any fetch when git would not take it for a branch name", async () => {
    const { project: p } = await project();

    for (const name of ["integ*", "a..b", "-x", "x.lock"]) {
      await expect(forge.startRun({ projectId: p.id, task: "Do it.", baseBranch: name })).rejects.toThrow(/not a valid branch name/);
    }
  });
});

describe("the Project's main branch", () => {
  it("is a setting, checked against the remote, used for reading and for Runs", async () => {
    const { project: p, remote } = await project();
    remote.createBranch("develop");
    remote.advance("develop-only.txt", "dev\n", { branch: "develop" });

    const saved = await forge.setDefaultBranch(p.id, "develop");
    const started = await forge.startRun({ projectId: p.id, task: "Do it." });
    await forge.whenIdle();
    const run = await forge.getRun(started.id);

    expect(saved.defaultBranch).toBe("develop");
    expect((await forge.listBranches(p.id)).default).toBe("develop");
    expect(git(run.worktreePath!, "ls-files")).toContain("develop-only.txt");
    expect(run.baseBranch).toBeNull();
  });

  it("is refused when the remote has no such branch", async () => {
    const { project: p } = await project();

    await expect(forge.setDefaultBranch(p.id, "nope")).rejects.toThrow(/does not exist on the remote/);
    await expect(forge.setDefaultBranch(p.id, "  ")).rejects.toThrow(/branch name/);
    await expect(forge.setDefaultBranch(p.id, "a..b")).rejects.toThrow(/not a valid branch name/);
  });
});
