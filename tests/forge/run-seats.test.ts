import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createForge, InvalidSeatError, SeatLockedError, type Forge, type ForgeDeps, type Project, type RunDetail } from "../../src/forge/forge.js";
import { fallbackCatalog } from "../../src/runner/catalog.js";
import { seatSettingsFromEnv } from "../../src/forge/seats.js";
import type { StepRequest, StepResult } from "../../src/runner/runner.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeRunner } from "../harness/fake-runner.js";
import { createRepoWithBareRemote, type TempRemote, type TempRepo } from "../harness/git.js";

/** The seats of a Run (overrides, freezing, what each Step used), through the Forge core: real git and PostgreSQL, scripted Runners, a fake code host. */

let pool: pg.Pool;
let drop: () => Promise<void>;
let worktrees: string;
const claude = createFakeRunner();
const codex = createFakeRunner();
const codeHost = createFakeCodeHost();
const cleanups: Array<() => void> = [];
const forges: Forge[] = [];
let counter = 0;

const isReviewer = (step: StepRequest) => step.instructions.includes("You are the Reviewer");
const answer = (step: StepRequest): StepResult | void => {
  if (isReviewer(step)) return { status: "succeeded", summary: "Summary: ok.\n\nVerdict: pass" };
  writeFileSync(join(step.cwd, "fix.txt"), "fix\n");
  writeFileSync(join(step.cwd, ".forgequor", "review-brief.md"), "What the Developer did.\n");
};

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  pool = db.pool;
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-run-seats-"));
});
afterAll(async () => {
  await Promise.all(forges.map((f) => f.whenIdle()));
  await drop();
  rmSync(worktrees, { recursive: true, force: true });
});
afterEach(async () => {
  claude.use(answer);
  codex.use(answer);
  claude.steps.length = 0;
  codex.steps.length = 0;
  codeHost.pullRequests.length = 0;
  await pool.query("DELETE FROM team_seats");
  cleanups.splice(0).forEach((c) => c());
});

function forgeWith(overrides: Partial<ForgeDeps> = {}): Forge {
  const created = createForge({ pool, runner: claude, artistRunner: codex, codeHost, worktreesRoot: worktrees, ...overrides });
  forges.push(created);
  return created;
}

async function project(f: Forge): Promise<Project> {
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/run-seats-${++counter}.git` }) as { repo: TempRepo; remote: TempRemote };
  cleanups.push(repo.cleanup, remote.cleanup);
  const registered = await f.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  return registered;
}

async function bugfix(f: Forge, p: Project): Promise<RunDetail> {
  const started = await f.startRun({ projectId: p.id, workflow: "bugfix", task: "The player cannot jump twice." });
  await f.whenIdle();
  return f.getRun(started.id);
}


describe("Seats per Run", () => {
  it("uses a Run's overrides for its Agent Steps only, field by field over the Team's settings", async () => {
    const f = forgeWith();
    const p = await project(f);
    await f.changeSeat("developer", { model: "team-model" });

    const started = await f.startRun({ projectId: p.id, workflow: "bugfix", task: "The player cannot jump twice.", seats: { developer: { runner: "codex" } } });
    await f.whenIdle();
    const run = await f.getRun(started.id);
    const next = await bugfix(f, p);

    expect(run.attempts[0]).toMatchObject({ runner: "codex", model: "team-model" });
    expect(next.attempts[0]).toMatchObject({ runner: "claude", model: "team-model" });
  });

  it("freezes the seats when the Run first starts, so neither a Team change nor a restart moves them", async () => {
    let now = new Date("2030-01-01T10:00:00Z");
    const f = forgeWith({ now: () => now });
    const p = await project(f);
    claude.use(() => ({ status: "quota_exhausted", resetsAt: new Date("2030-01-01T12:00:00Z") }));
    const started = await f.startRun({ projectId: p.id, workflow: "bugfix", task: "The player cannot jump twice.", seats: { developer: { model: "run-model" } } });
    await f.whenIdle();
    expect((await f.getRun(started.id)).state).toBe("paused");
    expect((await pool.query("SELECT seats FROM runs WHERE id = $1", [started.id])).rows[0].seats.developer).toEqual({ runner: "claude", model: "run-model" });

    await f.changeSeat("developer", { runner: "codex", model: "other" });
    claude.use(answer);
    codex.use(answer);
    now = new Date("2030-01-01T12:00:01Z");
    const restarted = forgeWith({ now: () => now });
    await restarted.resumePausedRuns();
    await restarted.whenIdle();

    const run = await f.getRun(started.id);
    expect(run.attempts.filter((a) => a.step === "bugfixer").map((a) => [a.runner, a.model, a.status])).toEqual([["claude", "run-model", "quota_exhausted"], ["claude", "run-model", "succeeded"]]);
    expect(codex.steps.filter((s) => !isReviewer(s))).toHaveLength(0);
  });

  it("keeps resolving the seats of a Run from before M4 (none frozen) from the Team, then freezes them", async () => {
    let now = new Date("2030-01-01T10:00:00Z");
    const f = forgeWith({ now: () => now });
    const p = await project(f);
    await f.changeSeat("developer", { runner: "codex" });
    codex.use(() => ({ status: "quota_exhausted", resetsAt: new Date("2030-01-01T12:00:00Z") }));
    const started = await f.startRun({ projectId: p.id, workflow: "bugfix", task: "The player cannot jump twice." });
    await f.whenIdle();
    await pool.query("UPDATE runs SET seats = NULL, seat_overrides = NULL WHERE id = $1", [started.id]);
    await f.changeSeat("developer", { runner: "claude" });
    claude.use(answer);
    now = new Date("2030-01-01T12:00:01Z");

    await f.resumePausedRuns();
    await f.whenIdle();

    const rows = (await f.getRun(started.id)).attempts.filter((a) => a.step === "bugfixer");
    expect(rows.map((a) => [a.runner, a.status])).toEqual([["codex", "quota_exhausted"], ["claude", "succeeded"]]);
    expect((await pool.query("SELECT seats FROM runs WHERE id = $1", [started.id])).rows[0].seats.developer.runner).toBe("claude");
  });

  it("refuses an unknown seat or Runner, and a field the environment holds, before creating anything", async () => {
    const f = forgeWith({ seats: seatSettingsFromEnv({ FORGEQUOR_DEVELOPER_MODEL: "env-model" }) });
    const p = await project(f);
    const start = (seats: unknown) => f.startRun({ projectId: p.id, workflow: "bugfix", task: "A bug.", seats: seats as never });

    await expect(start({ janitor: { runner: "claude" } })).rejects.toThrow(InvalidSeatError);
    await expect(start({ developer: { runner: "gemini" } })).rejects.toThrow(/not a Runner/);
    await expect(start({ developer: { model: "mine" } })).rejects.toThrow(SeatLockedError);
    await expect(start({ developer: { model: "mine" } })).rejects.toThrow(/FORGEQUOR_DEVELOPER_MODEL/);
    expect((await pool.query("SELECT 1 FROM runs WHERE project_id = $1", [p.id])).rowCount).toBe(0);
  });

  it("opens an Escalation naming the seat when a Run's override gives it a Runner Forgequor cannot start", async () => {
    const f = forgeWith({ artistRunner: undefined });
    const p = await project(f);

    const started = await f.startRun({ projectId: p.id, workflow: "bugfix", task: "A bug.", seats: { developer: { runner: "codex" } } });
    await f.whenIdle();

    const open = (await f.getRun(started.id)).gates.find((g) => g.kind === "escalation" && !g.decidedAt);
    expect(open?.reason).toMatch(/seat "developer" \(Forgequor has no codex Runner\)/);
  });

  describe("effort", () => {
    const effortCatalog = () => {
      const catalog = fallbackCatalog();
      catalog.codex = {
        models: [
          { id: "gpt-terra", efforts: ["low", "medium", "high"], defaultEffort: "low" },
          { id: "gpt-sol", efforts: ["low", "ultra"], defaultEffort: "low" },
        ],
        defaultModel: "gpt-terra",
        efforts: ["low", "medium", "high"],
        fallback: false,
      };
      return catalog;
    };

    it("gives one Run its own effort, over the Team's, reaches the CLI request and the attempt, and leaves the Team alone", async () => {
      const f = forgeWith({ catalog: effortCatalog() });
      const p = await project(f);
      await f.changeSeat("developer", { effort: "low" });

      const started = await f.startRun({ projectId: p.id, workflow: "bugfix", task: "The player cannot jump twice.", seats: { developer: { effort: "max" } } });
      await f.whenIdle();
      const run = await f.getRun(started.id);

      expect(run.attempts[0]).toMatchObject({ runner: "claude", effort: "max" });
      expect(claude.steps.find((s) => !isReviewer(s))?.effort).toBe("max");
      expect((await pool.query("SELECT seats FROM runs WHERE id = $1", [started.id])).rows[0].seats.developer.effort).toBe("max");
      expect((await f.team()).seats.find((s) => s.seat === "developer")?.effort.value).toBe("low");
    });

    it("freezes the effort with the Run's Seats, so a later Team change leaves the Run alone", async () => {
      const f = forgeWith({ catalog: effortCatalog() });
      const p = await project(f);
      const started = await f.startRun({ projectId: p.id, workflow: "bugfix", task: "A bug.", seats: { developer: { effort: "high" } } });
      await f.whenIdle();
      await f.changeSeat("developer", { effort: "low" });
      expect((await pool.query("SELECT seats FROM runs WHERE id = $1", [started.id])).rows[0].seats.developer.effort).toBe("high");
    });

    it("refuses an effort the Seat could not run, after the override, naming the accepted levels, before creating anything", async () => {
      const f = forgeWith({ catalog: effortCatalog() });
      const p = await project(f);
      await f.changeSeat("developer", { effort: "max" });
      const start = (seats: unknown) => f.startRun({ projectId: p.id, workflow: "bugfix", task: "A bug.", seats: seats as never });

      await expect(start({ developer: { effort: "turbo" } })).rejects.toThrow(InvalidSeatError);
      await expect(start({ developer: { effort: "turbo" } })).rejects.toThrow(/low, medium, high, xhigh, max/);
      // A Runner override that strands the Team's effort is refused too; one that gives its own effort is fine.
      await expect(start({ developer: { runner: "codex", model: "gpt-sol" } })).rejects.toThrow(/"max" is not an effort level of codex with model gpt-sol/);
      await expect(start({ developer: { runner: "codex", model: "gpt-sol", effort: "ultra" } })).resolves.toBeTruthy();
      expect((await pool.query("SELECT 1 FROM runs WHERE project_id = $1", [p.id])).rowCount).toBe(1);
    });

    it("refuses an effort the environment holds, as locked", async () => {
      const f = forgeWith({ seats: seatSettingsFromEnv({ FORGEQUOR_DEVELOPER_EFFORT: "high" }), catalog: effortCatalog() });
      const p = await project(f);
      const start = f.startRun({ projectId: p.id, workflow: "bugfix", task: "A bug.", seats: { developer: { effort: "low" } } });
      await expect(start).rejects.toThrow(SeatLockedError);
      await expect(start).rejects.toThrow(/FORGEQUOR_DEVELOPER_EFFORT/);
    });
  });
});

describe("What a Step really used (pol-10)", () => {
  it("records the model the Runner reports while the Step still runs, when the seat left it to the default", async () => {
    const f = forgeWith();
    const p = await project(f);
    // The attempt as read at the first update that shows a model.
    const heard = new Promise<RunDetail["attempts"][number]>((resolve) => {
      const off = f.subscribe(async (u) => {
        if (u.type !== "changed") return;
        const attempt = (await f.getRun(u.runId)).attempts[0];
        if (!attempt?.model) return;
        off();
        resolve(attempt);
      });
    });
    let whileRunning: RunDetail["attempts"][number] | undefined;
    claude.use(async (step, emit) => {
      if (isReviewer(step)) return answer(step);
      emit({ kind: "other", summary: "system init", raw: "{}", used: { model: "claude-sonnet-4-6" } });
      whileRunning = await heard;
      return answer(step);
    });

    const run = await bugfix(f, p);

    expect(whileRunning).toMatchObject({ status: "running", model: "claude-sonnet-4-6" });
    expect(run.attempts[0]).toMatchObject({ runner: "claude", model: "claude-sonnet-4-6", effort: null, status: "succeeded" });
  });

  it("takes the model and effort the Runner says over the seat's names for them, and keeps the seat's when it says nothing", async () => {
    // Two identical launches on purpose: no duplicate-click window.
    const f = forgeWith({ duplicateLaunchMs: 0 });
    const p = await project(f);
    await f.changeSeat("developer", { model: "opus", effort: "high" });
    claude.use((step, emit) => {
      if (!isReviewer(step)) emit({ kind: "other", summary: "system init", raw: "{}", used: { model: "claude-opus-5-5" } });
      return answer(step);
    });
    const reported = await bugfix(f, p);
    claude.use(answer);

    const silent = await bugfix(f, p);

    expect(reported.attempts[0]).toMatchObject({ model: "claude-opus-5-5", effort: "high" });
    expect(silent.attempts[0]).toMatchObject({ model: "opus", effort: "high" });
  });

  it("keeps the model unknown when neither the seat nor the Runner names one", async () => {
    const f = forgeWith();
    const p = await project(f);

    const run = await bugfix(f, p);

    expect(run.attempts[0]).toMatchObject({ runner: "claude", model: null, effort: null });
  });
});
