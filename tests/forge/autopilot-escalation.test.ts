import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createForge, type Forge, type Project, type RunDetail } from "../../src/forge/forge.js";
import type { StepRequest, StepResult } from "../../src/runner/runner.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeNotifier } from "../harness/fake-notifier.js";
import { createFakeRunner, isOrchestrator, withOrchestrator, type OrchestratorAnswer } from "../harness/fake-runner.js";
import { createRepoWithBareRemote } from "../harness/git.js";

/** Escalations and Hand-backs on Autopilot, through the Forge core: real git and PostgreSQL, a scripted Orchestrator. */

let pool: pg.Pool;
let drop: () => Promise<void>;
let worktrees: string;
let forge: Forge;
let fakeNow = new Date("2030-01-01T10:00:00Z");
const claude = createFakeRunner();
const codeHost = createFakeCodeHost();
const notifier = createFakeNotifier();
const cleanups: Array<() => void> = [];
const forges: Forge[] = [];
let counter = 0;

const newForge = () => {
  const created = createForge({ pool, runner: claude, codeHost, worktreesRoot: worktrees, notifier, now: () => fakeNow });
  forges.push(created);
  return created;
};

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  pool = db.pool;
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-autopilot-escalation-"));
  forge = newForge();
});
afterAll(async () => {
  await Promise.all(forges.map((f) => f.whenIdle()));
  for (const run of await forge.listRuns({ state: "paused" })) await forge.abandonRun(run.id);
  await drop();
  rmSync(worktrees, { recursive: true, force: true });
});
afterEach(() => {
  claude.use(() => {});
  claude.steps.length = 0;
  claude.sessions.clear();
  codeHost.pullRequests.length = 0;
  notifier.sent.length = 0;
  fakeNow = new Date("2030-01-01T10:00:00Z");
  cleanups.splice(0).forEach((c) => c());
});

async function project(): Promise<Project> {
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/autopilot-escalation-${++counter}.git` });
  cleanups.push(repo.cleanup, remote.cleanup);
  const registered = await forge.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  return registered;
}

const isReviewer = (step: StepRequest) => step.instructions.includes("You are the Reviewer");
const isDeveloper = (step: StepRequest) => !isOrchestrator(step) && !isReviewer(step);
const developerCalls = () => claude.steps.filter(isDeveloper);
const orchestratorCalls = () => claude.steps.filter(isOrchestrator);

/**
 * The Developer works and the Reviewer passes, unless `failing` says that call fails (the Developer's or the Reviewer's,
 * counted from 1); the Orchestrator answers from `answers`.
 */
function team(answers: OrchestratorAnswer[], failing: { developer?: (n: number) => boolean; reviewer?: (n: number) => boolean } = {}) {
  let developers = 0;
  let reviewers = 0;
  claude.use(
    withOrchestrator((step: StepRequest): StepResult | void => {
      if (isReviewer(step)) {
        if (failing.reviewer?.(++reviewers)) return { status: "failed", error: "the reviewer crashed" };
        return { status: "succeeded", summary: "Summary: It fixes the bug.\n\nFindings:\n- None.\n\nDoubts: None.\n\nVerdict: pass" };
      }
      if (failing.developer?.(++developers)) return { status: "failed", error: "the developer crashed" };
      writeFileSync(join(step.cwd, "fix.txt"), `fix ${claude.steps.length}\n`);
      writeFileSync(join(step.cwd, ".forgequor", "review-brief.md"), "What the Developer did.\n");
    }, answers),
  );
}

const approve = (reasoning = "The Review passed and the Checks are green.") => ({ action: "approve", reasoning });
const retry = (feedback?: string, reasoning = "A crash looks transient.") => ({ action: "retry", ...(feedback ? { feedback } : {}), reasoning });
const goBack = (target = "developer", feedback = "Redo the work from the start.", reasoning = "The Reviewer cannot judge it, so look again.") => ({ action: "go_back", target, feedback, reasoning });

async function autopilotRun(p: Project, autopilot: Record<string, unknown> = { enabled: true }): Promise<RunDetail> {
  const started = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "The player cannot jump twice.", autopilot } as any);
  await forge.whenIdle();
  return forge.getRun(started.id);
}

const escalations = (r: RunDetail) => r.gates.filter((g) => g.kind === "escalation");
const finalGates = (r: RunDetail) => r.gates.filter((g) => g.kind === "final");

describe("an Escalation on Autopilot", () => {
  it("is retried by the Orchestrator, with its Feedback, and the Run goes on to Approved with no human decision", async () => {
    const p = await project();
    team([retry("It crashed once; run it again, and keep the change small."), approve()], { developer: (n) => n === 1 });

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    expect(escalations(run)).toMatchObject([{ stepId: "developer", decision: "retry", decidedBy: "orchestrator", feedback: "It crashed once; run it again, and keep the change small.", reasoning: "A crash looks transient.", handedBack: null }]);
    expect(developerCalls()).toHaveLength(2);
    expect(developerCalls()[1]!.prompt).toContain("keep the change small");
    expect(notifier.sent.map((n) => n.message)).toEqual([`Run #${run.id} "${run.title}": approved, waiting for your merge`]);
  });

  it("numbers a retried Step after its own attempts, not after the Orchestrator's calls", async () => {
    const p = await project();
    team([retry(), retry(), approve()], { developer: (n) => n === 1, reviewer: (n) => n === 1 });

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    // The Orchestrator's second call was about the review Step: it must not push the Reviewer's retry to attempt 3.
    expect(run.attempts.filter((a) => a.step === "reviewer-a").map((a) => [a.attempt, a.status])).toEqual([
      [1, "failed"],
      [2, "succeeded"],
    ]);
  });

  it("is retried with no Feedback at all", async () => {
    const p = await project();
    team([retry(), approve()], { developer: (n) => n === 1 });

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    expect(escalations(run)).toMatchObject([{ decision: "retry", decidedBy: "orchestrator", feedback: null }]);
  });

  it("is answered by going back to an earlier done Step, with Feedback", async () => {
    const p = await project();
    team([goBack("developer", "Start again, and write the test first."), approve()], { reviewer: (n) => n === 1 });

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    expect(escalations(run)).toMatchObject([{ stepId: "review", decision: "go_back", decidedBy: "orchestrator", feedback: "Start again, and write the test first." }]);
    expect(developerCalls()).toHaveLength(2);
    expect(developerCalls()[1]!.prompt).toContain("write the test first");
  });

  it("tells the Orchestrator the failure, the Steps it can go back to and that abandoning is not offered", async () => {
    const p = await project();
    team([retry(), approve()], { developer: (n) => n === 1 });

    await autopilotRun(p);

    const [call] = orchestratorCalls();
    expect(call!.readonly).toBe(true);
    expect(call!.prompt).toContain("the developer crashed");
    expect(call!.prompt).toContain("retry");
    expect(call!.prompt).not.toContain('"action": "abandon"');
    expect(call!.prompt).not.toContain('"action": "approve"');
  });

  it("is handed back, with the history, once it has been retried three times for the same Step", async () => {
    const p = await project();
    team([retry("Again.")], { developer: () => true });

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(escalations(run).map((g) => [g.decision, g.decidedBy])).toEqual([["retry", "orchestrator"], ["retry", "orchestrator"], ["retry", "orchestrator"], [null, "human"]]);
    const open = escalations(run).at(-1)!;
    expect(open.handedBack).toMatchObject({ reason: "cap_reached" });
    expect(open.handedBack!.recommendation).toContain("Again.");
    expect(orchestratorCalls()).toHaveLength(4);
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]!.message).toMatch(/Escalation.*handed back/i);
  });

  it("counts retries and go-backs together against the Step that failed", async () => {
    const p = await project();
    team([goBack(), retry(), goBack(), goBack()], { reviewer: () => true });

    const run = await autopilotRun(p);

    expect(escalations(run).filter((g) => g.decidedBy === "orchestrator")).toHaveLength(3);
    expect(escalations(run).at(-1)!.handedBack).toMatchObject({ reason: "cap_reached" });
  });

  it("honours the cap given at launch", async () => {
    const p = await project();
    team([retry()], { developer: () => true });

    const run = await autopilotRun(p, { enabled: true, maxRejections: 1 });

    expect(escalations(run).map((g) => g.decision)).toEqual(["retry", null]);
    expect(escalations(run).at(-1)!.handedBack).toMatchObject({ reason: "cap_reached" });
  });

  it("never abandons: an answer that abandons is invalid, and the Escalation is handed back", async () => {
    const p = await project();
    team([{ action: "abandon", reasoning: "Hopeless." }], { developer: () => true });

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(escalations(run)).toMatchObject([{ decision: null, handedBack: { reason: "invalid_decision" } }]);
    expect(orchestratorCalls()).toHaveLength(2);
  });

  it.each([
    ["no Feedback", { action: "go_back", target: "developer", reasoning: "x" }],
    ["a Step that cannot be gone back to", { action: "go_back", target: "nowhere", feedback: "y", reasoning: "x" }],
  ])("asks again when going back has %s", async (_what, invalid) => {
    const p = await project();
    team([invalid, goBack("developer", "Redo it."), approve()], { reviewer: (n) => n === 1 });

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    expect(escalations(run)[0]).toMatchObject({ decision: "go_back", decidedBy: "orchestrator", feedback: "Redo it." });
    expect(orchestratorCalls()[1]!.prompt).toMatch(/not valid/i);
  });

  it("is handed back, with its recommendation, when the Orchestrator suggests abandoning the Run", async () => {
    const p = await project();
    team([{ action: "hand_back", reason: "abandon_suggested", recommendation: "The Developer keeps crashing; close the pull request." }], { developer: () => true });

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(escalations(run)).toEqual([expect.objectContaining({ decision: null, handedBack: { reason: "abandon_suggested", recommendation: "The Developer keeps crashing; close the pull request." } })]);
    expect(notifier.sent.map((n) => n.message)).toEqual([expect.stringMatching(/Escalation.*handed back/i)]);
  });

  it("stays the human's when the Escalation kind is kept human", async () => {
    const p = await project();
    team([retry()], { developer: () => true });

    const run = await autopilotRun(p, { enabled: true, keepHuman: ["escalation"] });

    expect(run.state).toBe("waiting");
    expect(orchestratorCalls()).toHaveLength(0);
    expect(escalations(run)).toMatchObject([{ decision: null, decidedBy: "human", handedBack: null }]);
    expect(notifier.sent.map((n) => n.message)).toEqual([expect.stringContaining("Escalation:")]);
  });

  it("is listed for the human only once it has been handed back", async () => {
    const p = await project();
    team([{ action: "hand_back", reason: "no_recommendation", recommendation: "Ask." }], { developer: () => true });

    const run = await autopilotRun(p);

    expect((await forge.listOpenGates()).filter((g) => g.runId === run.id).map((g) => [g.kind, g.handedBack?.reason])).toEqual([["escalation", "no_recommendation"]]);
  });

  it("can be answered by the human after a Hand-back, and Autopilot decides the later Gates", async () => {
    const p = await project();
    team([{ action: "hand_back", reason: "no_recommendation", recommendation: "Ask." }, approve()], { developer: (n) => n === 1 });
    const handedBack = await autopilotRun(p);

    await forge.decideGate({ gateId: escalations(handedBack)[0]!.id, action: "retry" });
    await forge.whenIdle();

    const run = await forge.getRun(handedBack.id);
    expect(run.state).toBe("approved");
    expect(escalations(run)).toMatchObject([{ decision: "retry", decidedBy: "human", handedBack: { reason: "no_recommendation" } }]);
    expect(finalGates(run)).toMatchObject([{ decision: "approve", decidedBy: "orchestrator" }]);
  });
});

describe("an Orchestrator that fails", () => {
  it("never opens an Escalation: it crashes at an Escalation and the Gate is handed back", async () => {
    const p = await project();
    team([() => ({ status: "failed", error: "boom" })], { developer: () => true });

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(run.gates).toHaveLength(1);
    expect(escalations(run)[0]!.handedBack).toMatchObject({ reason: "failed" });
  });

  it("never opens an Escalation: it times out at the final Gate and the Gate is handed back", async () => {
    const p = await project();
    const slow = createForge({ pool, runner: claude, codeHost, worktreesRoot: worktrees, notifier, now: () => fakeNow, stepTimeoutMs: 80 });
    forges.push(slow);
    team([(step) => new Promise((resolve) => step.signal?.addEventListener("abort", () => resolve({ status: "failed", error: "killed" })))]);
    const started = await slow.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it.", autopilot: { enabled: true } } as any);
    await slow.whenIdle();

    const run = await slow.getRun(started.id);
    expect(run.state).toBe("waiting");
    expect(run.gates.filter((g) => g.kind === "escalation")).toEqual([]);
    expect(finalGates(run)[0]!.handedBack).toMatchObject({ reason: "failed", recommendation: expect.stringContaining("timed out") });
  });

  it("never opens an Escalation: its answer is unreadable twice", async () => {
    const p = await project();
    team(["no idea", "still none"]);

    const run = await autopilotRun(p);

    expect(escalations(run)).toEqual([]);
    expect(finalGates(run)[0]!.handedBack).toMatchObject({ reason: "invalid_decision" });
  });
});

describe("an Orchestrator whose Quota is exhausted", () => {
  it("is taken over while paused: the Run waits for the human, who decides the open Gate", async () => {
    const p = await project();
    team([() => ({ status: "quota_exhausted", resetsAt: new Date("2030-01-01T12:00:00Z") })]);
    const paused = await autopilotRun(p);
    expect(paused.state).toBe("paused");
    notifier.sent.length = 0;

    const taken = await forge.takeOverRun(paused.id);

    expect(taken).toMatchObject({ state: "waiting", autopilot: null, resumeAt: null });
    expect(notifier.sent.map((n) => n.message)).toEqual([expect.stringContaining("final Gate open")]);
    await forge.decideGate({ gateId: finalGates(taken)[0]!.id, action: "approve" });
    expect(await forge.getRun(paused.id)).toMatchObject({ state: "approved" });
    expect(orchestratorCalls()).toHaveLength(1);
  });

  it("pauses the Run until the reset, notifies the human, and decides again after it", async () => {
    const p = await project();
    const resetsAt = new Date("2030-01-01T12:00:00Z");
    team([() => ({ status: "quota_exhausted", resetsAt }), approve("After the reset.")]);

    const paused = await autopilotRun(p);

    expect(paused.state).toBe("paused");
    expect(paused.resumeAt).toEqual(resetsAt);
    expect(finalGates(paused)).toMatchObject([{ decision: null, handedBack: null }]);
    expect(notifier.sent.map((n) => n.message)).toEqual([expect.stringContaining("paused on an exhausted Quota until")]);
    expect(paused.attempts.find((a) => a.step === "orchestrator")).toMatchObject({ status: "quota_exhausted" });

    // Not yet: the Quota is still out.
    await forge.resumePausedRuns();
    await forge.whenIdle();
    expect((await forge.getRun(paused.id)).state).toBe("paused");
    expect(orchestratorCalls()).toHaveLength(1);

    fakeNow = new Date("2030-01-01T12:00:01Z");
    await forge.resumePausedRuns();
    await forge.whenIdle();

    const run = await forge.getRun(paused.id);
    expect(run.state).toBe("approved");
    expect(finalGates(run)).toMatchObject([{ decision: "approve", decidedBy: "orchestrator", reasoning: "After the reset." }]);
    expect(developerCalls()).toHaveLength(1);
  });

  it("does not show the paused Gate to the human, and pauses an Escalation the same way", async () => {
    const p = await project();
    team([() => ({ status: "quota_exhausted", resetsAt: null }), retry(), approve()], { developer: (n) => n === 1 });

    const paused = await autopilotRun(p);

    expect(paused.state).toBe("paused");
    expect((await forge.listOpenGates()).filter((g) => g.runId === paused.id)).toEqual([]);

    fakeNow = new Date("2030-01-01T10:16:00Z");
    await forge.resumePausedRuns();
    await forge.whenIdle();
    expect((await forge.getRun(paused.id)).state).toBe("approved");
  });
});

describe("after a restart of Forgequor", () => {
  it("decides again an Escalation the Orchestrator had not answered", async () => {
    const p = await project();
    team([retry("After the restart."), approve()], { developer: (n) => n === 1 });
    const kept = await autopilotRun(p, { enabled: true, keepHuman: ["escalation"] });
    expect(kept.state).toBe("waiting");
    await pool.query("UPDATE runs SET autopilot = autopilot || '{\"keepHuman\": []}'::jsonb WHERE id = $1", [kept.id]);
    expect(orchestratorCalls()).toHaveLength(0);

    const restarted = newForge();
    await restarted.recoverAfterRestart();
    await restarted.whenIdle();

    const run = await restarted.getRun(kept.id);
    expect(run.state).toBe("approved");
    expect(escalations(run)).toMatchObject([{ decision: "retry", decidedBy: "orchestrator", feedback: "After the restart." }]);
  });

  it("does not ask the Orchestrator again about a Gate it handed back, or one the human kept", async () => {
    const p = await project();
    team([{ action: "hand_back", reason: "no_recommendation", recommendation: "Ask." }]);
    const handedBack = await autopilotRun(p);
    const kept = await autopilotRun(await project(), { enabled: true, keepHuman: ["final"] });
    expect(orchestratorCalls()).toHaveLength(1);

    const restarted = newForge();
    await restarted.recoverAfterRestart();
    await restarted.whenIdle();

    expect(orchestratorCalls()).toHaveLength(1);
    expect((await restarted.getRun(handedBack.id)).state).toBe("waiting");
    expect((await restarted.getRun(kept.id)).state).toBe("waiting");
  });
});
