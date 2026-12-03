import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createForge, RunNotFoundError, RunStateError, type Forge, type Project, type RunDetail } from "../../src/forge/forge.js";
import type { StepRequest, StepResult } from "../../src/runner/runner.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeNotifier } from "../harness/fake-notifier.js";
import { createFakeRunner, isOrchestrator, withOrchestrator, type OrchestratorAnswer } from "../harness/fake-runner.js";
import { createRepoWithBareRemote } from "../harness/git.js";
import { until } from "../harness/wait.js";

/** A Run on Autopilot, through the Forge core: real git and PostgreSQL, a scripted Orchestrator, a fake code host. */

let pool: pg.Pool;
let drop: () => Promise<void>;
let worktrees: string;
let forge: Forge;
const claude = createFakeRunner();
const codeHost = createFakeCodeHost();
const notifier = createFakeNotifier();
const cleanups: Array<() => void> = [];
const forges: Forge[] = [];
let counter = 0;

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  pool = db.pool;
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-autopilot-"));
  forge = createForge({ pool, runner: claude, codeHost, worktreesRoot: worktrees, notifier });
  forges.push(forge);
});
afterAll(async () => {
  await Promise.all(forges.map((f) => f.whenIdle()));
  await drop();
  rmSync(worktrees, { recursive: true, force: true });
});
afterEach(() => {
  claude.use(() => {});
  claude.steps.length = 0;
  claude.sessions.clear();
  codeHost.pullRequests.length = 0;
  notifier.sent.length = 0;
  cleanups.splice(0).forEach((c) => c());
});

async function project(): Promise<Project> {
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/autopilot-${++counter}.git` });
  cleanups.push(repo.cleanup, remote.cleanup);
  const registered = await forge.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  return registered;
}

/** The Developer works and the Reviewer passes; the Orchestrator answers from `answers`. */
function team(answers: OrchestratorAnswer[]) {
  claude.use(
    withOrchestrator((step: StepRequest): StepResult | void => {
      if (step.instructions.includes("You are the Reviewer")) return { status: "succeeded", summary: "Summary: It fixes the bug.\n\nFindings:\n- None.\n\nDoubts: None.\n\nVerdict: pass" };
      writeFileSync(join(step.cwd, "fix.txt"), `fix ${claude.steps.length}\n`);
      writeFileSync(join(step.cwd, ".forgequor", "review-brief.md"), "What the Developer did.\n");
    }, answers),
  );
}

const approve = (reasoning = "The Review passed and the Checks are green.") => ({ action: "approve", reasoning });
const reject = (feedback = "Add a test for the second jump.", reasoning = "No test covers the second jump.") => ({ action: "reject", feedback, reasoning });

async function autopilotRun(p: Project, autopilot: Record<string, unknown> = { enabled: true }): Promise<RunDetail> {
  const started = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "The player cannot jump twice.", autopilot } as any);
  await forge.whenIdle();
  return forge.getRun(started.id);
}

const orchestratorCalls = () => claude.steps.filter(isOrchestrator);
const finalGates = (r: RunDetail) => r.gates.filter((g) => g.kind === "final");

describe("a bugfix Run on Autopilot", () => {
  it("reaches Approved with no human decision, the Orchestrator signing the final Gate with its reasoning", async () => {
    const p = await project();
    team([approve("All good.")]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    expect(run.autopilot).toMatchObject({ directives: "", keepHuman: [], maxRejections: 3, maxTurns: 6 });
    expect(finalGates(run)).toMatchObject([{ decision: "approve", decidedBy: "orchestrator", reasoning: "All good.", handedBack: null }]);
    expect(run.prNumber).toBe(1);
    expect(run.steps.every((s) => s.status === "done")).toBe(true);
  });

  it("records each Orchestrator call as an attempt with its Runner, model and effort", async () => {
    const p = await project();
    team([approve()]);

    const run = await autopilotRun(p);

    expect(run.attempts.filter((a) => a.step === "orchestrator").map((a) => [a.stepId, a.runner, a.model, a.effort, a.status])).toEqual([["final", "claude", "sonnet", "high", "succeeded"]]);
  });

  it("records the model its Runner reports over the seat's name for it (pol-10)", async () => {
    const p = await project();
    team([(_step, emit) => {
      emit({ kind: "other", summary: "system init", raw: "{}", used: { model: "claude-opus-5-5" } });
      return { status: "succeeded", summary: JSON.stringify(approve()) };
    }]);

    const run = await autopilotRun(p);

    expect(run.attempts.find((a) => a.step === "orchestrator")).toMatchObject({ model: "claude-opus-5-5", effort: "high", status: "succeeded" });
  });

  it("reads the Orchestrator's Seat from the Run's overrides, frozen with it", async () => {
    const p = await project();
    team([approve()]);

    const started = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it.", autopilot: { enabled: true }, seats: { orchestrator: { model: "sonnet", effort: "medium" } } } as any);
    await forge.whenIdle();

    const run = await forge.getRun(started.id);
    expect(run.attempts.find((a) => a.step === "orchestrator")).toMatchObject({ model: "sonnet", effort: "medium" });
  });

  it("notifies the human once, when the Run is Approved, and not when the Gate opens", async () => {
    const p = await project();
    team([approve()]);

    const run = await autopilotRun(p);

    expect(notifier.sent.map((n) => n.message)).toEqual([`Run #${run.id} "${run.title}": approved, waiting for your merge`]);
  });

  it("gives the Orchestrator the Directives, the Gate and where the Run's material lives, read-only", async () => {
    const p = await project();
    team([approve()]);

    const run = await autopilotRun(p, { enabled: true, directives: "Never touch the save format." });

    const [call] = orchestratorCalls();
    expect(call!.readonly).toBe(true);
    expect(call!.cwd).toBe(run.worktreePath);
    expect(call!.model).toBe("sonnet");
    expect(call!.prompt).toContain("Never touch the save format.");
    expect(call!.prompt).toContain("The player cannot jump twice.");
    expect(call!.prompt).toContain("What the Developer did.");
    expect(call!.prompt).toContain("approve");
    expect(call!.prompt).not.toContain('"action": "abandon"');
  });

  it("leaves a Gate kind the human kept open for them, without calling the Orchestrator", async () => {
    const p = await project();
    team([approve()]);

    const run = await autopilotRun(p, { enabled: true, keepHuman: ["final"] });

    expect(run.state).toBe("waiting");
    expect(orchestratorCalls()).toHaveLength(0);
    expect(finalGates(run)).toMatchObject([{ decision: null, decidedBy: "human", handedBack: null }]);
    expect(notifier.sent.map((n) => n.message)).toEqual([expect.stringContaining("final Gate open")]);
  });

  it("decides again, after a restart, a Gate the Orchestrator had not answered", async () => {
    const p = await project();
    team([approve("Decided after the restart.")]);
    // The Gate waits, undecided, on a Run on Autopilot: what a restart in the middle of a decision leaves.
    const run = await autopilotRun(p, { enabled: true, keepHuman: ["final"] });
    await pool.query("UPDATE runs SET autopilot = autopilot || '{\"keepHuman\": []}'::jsonb WHERE id = $1", [run.id]);
    expect(orchestratorCalls()).toHaveLength(0);

    const restarted = createForge({ pool, runner: claude, codeHost, worktreesRoot: worktrees, notifier });
    forges.push(restarted);
    await restarted.recoverAfterRestart();
    await restarted.whenIdle();

    expect(await restarted.getRun(run.id)).toMatchObject({ state: "approved" });
  });

  it("a Run without Autopilot is answered by the human, as before", async () => {
    const p = await project();
    team([approve()]);

    const started = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it." });
    await forge.whenIdle();

    const run = await forge.getRun(started.id);
    expect(run.autopilot).toBeNull();
    expect(run.state).toBe("waiting");
    expect(orchestratorCalls()).toHaveLength(0);
  });

  it("sends the Developer back with the Orchestrator's Feedback when it rejects, then approves", async () => {
    const p = await project();
    team([reject("Add a test for the second jump."), approve()]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    expect(run.iteration).toBe(2);
    expect(finalGates(run).map((g) => [g.decision, g.decidedBy, g.feedback])).toEqual([
      ["reject", "orchestrator", "Add a test for the second jump."],
      ["approve", "orchestrator", null],
    ]);
    const developers = claude.steps.filter((s) => !isOrchestrator(s) && !s.instructions.includes("You are the Reviewer"));
    expect(developers[1]!.prompt).toContain("Add a test for the second jump.");
  });

  it("hands the Gate back, with the history, once it has rejected three times for a Step", async () => {
    const p = await project();
    team([reject("First.")]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(finalGates(run).map((g) => [g.decision, g.decidedBy])).toEqual([["reject", "orchestrator"], ["reject", "orchestrator"], ["reject", "orchestrator"], [null, "human"]]);
    const open = finalGates(run).at(-1)!;
    expect(open.handedBack).toMatchObject({ reason: "cap_reached" });
    expect(open.handedBack!.recommendation).toContain("First.");
    expect(orchestratorCalls()).toHaveLength(4);
    expect(notifier.sent.map((n) => n.message)).toEqual([expect.stringContaining("final Gate open")]);
  });

  it("honours the caps given at launch", async () => {
    const p = await project();
    team([reject()]);

    const run = await autopilotRun(p, { enabled: true, maxRejections: 1 });

    expect(finalGates(run).map((g) => g.decision)).toEqual(["reject", null]);
    expect(finalGates(run).at(-1)!.handedBack).toMatchObject({ reason: "cap_reached" });
  });

  it("asks again, once, when the answer is invalid, and uses the second", async () => {
    const p = await project();
    team(["I think it looks fine.", approve("Fine now.")]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    expect(orchestratorCalls()).toHaveLength(2);
    expect(orchestratorCalls()[1]!.prompt).toMatch(/not valid|invalid/i);
    expect(finalGates(run)[0]).toMatchObject({ decidedBy: "orchestrator", reasoning: "Fine now." });
  });

  it("hands the Gate back, without an Escalation, when the answer is invalid twice", async () => {
    const p = await project();
    team(["Looks fine.", { action: "approve" }]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(run.gates.filter((g) => g.kind === "escalation")).toEqual([]);
    expect(finalGates(run)[0]!.handedBack).toMatchObject({ reason: "invalid_decision" });
    expect(finalGates(run)[0]!.decision).toBeNull();
  });

  it("never abandons: an answer that abandons is invalid, and the Gate is handed back", async () => {
    const p = await project();
    team([{ action: "abandon", reasoning: "Hopeless." }]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(finalGates(run)[0]).toMatchObject({ decision: null, handedBack: { reason: "invalid_decision" } });
  });

  it("refuses a rejection without Feedback like the Gate does, asking again", async () => {
    const p = await project();
    team([{ action: "reject", reasoning: "No." }, approve()]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    expect(orchestratorCalls()).toHaveLength(2);
  });

  it("hands the Gate back, with its recommendation, when the Orchestrator has none to give", async () => {
    const p = await project();
    team([{ action: "hand_back", reason: "no_recommendation", recommendation: "Both fixes are defensible; the human knows the save format." }]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(finalGates(run)[0]!.handedBack).toEqual({ reason: "no_recommendation", recommendation: "Both fixes are defensible; the human knows the save format." });
  });

  it("hands the Gate back, without an Escalation, when the Orchestrator fails", async () => {
    const p = await project();
    team([() => ({ status: "failed", error: "boom" })]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(run.gates.filter((g) => g.kind === "escalation")).toEqual([]);
    expect(finalGates(run)[0]!.handedBack).toMatchObject({ reason: "failed" });
    expect(run.attempts.find((a) => a.step === "orchestrator")).toMatchObject({ status: "failed", error: "boom" });
  });

  it("fails the call and puts the worktree back when the Orchestrator changes anything outside the Run Notes", async () => {
    const p = await project();
    team([
      (step) => {
        writeFileSync(join(step.cwd, "sneaky.txt"), "changed\n");
        writeFileSync(join(step.cwd, ".forgequor", "orchestrator-notes.md"), "my notes\n");
        return { status: "succeeded", summary: JSON.stringify(approve()) };
      },
    ]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("waiting");
    expect(finalGates(run)[0]).toMatchObject({ decision: null, handedBack: { reason: "failed" } });
    expect(existsSync(join(run.worktreePath!, "sneaky.txt"))).toBe(false);
    expect(existsSync(join(run.worktreePath!, ".forgequor", "orchestrator-notes.md"))).toBe(true);
  });

  it("starts a fresh session at each Gate (osg-01)", async () => {
    const p = await project();
    team([reject(), approve()]);

    await autopilotRun(p);

    const [first, second] = orchestratorCalls();
    expect(first!.session).toEqual({ start: true });
    expect(second!.session).toEqual({ start: true });
  });

  it("tells each Gate's fresh session the decisions it took earlier in the Run, their reasoning cut short (osg-01)", async () => {
    const p = await project();
    const long = `No test covers the second jump. ${"x".repeat(900)}END-OF-REASONING`;
    team([reject("Add a test.", long), approve()]);

    const run = await autopilotRun(p, { enabled: true, directives: "Be strict about tests." });

    expect(run.state).toBe("approved");
    const [first, second] = orchestratorCalls();
    expect(first!.prompt).toMatch(/Earlier decisions in this Run:\n\(none yet\)/);
    expect(second!.prompt).toContain("Earlier decisions in this Run:\n1. final Gate");
    for (const text of ["reject with Feedback: Add a test.", "No test covers the second jump.", "Be strict about tests."]) expect(second!.prompt).toContain(text);
    expect(second!.prompt).not.toContain("END-OF-REASONING");
  });

  it("resumes its own Gate's session to ask again after an invalid answer (osg-01)", async () => {
    const p = await project();
    team([reject(), "I think it looks fine.", approve()]);

    const run = await autopilotRun(p);

    expect(run.state).toBe("approved");
    const [first, second, retry] = orchestratorCalls();
    expect([first!.session, second!.session]).toEqual([{ start: true }, { start: true }]);
    const [, secondGateSession] = [...claude.sessions];
    expect(retry!.session).toEqual({ resume: secondGateSession });
    expect(retry!.prompt).toMatch(/not valid/);
  });

  it("starts the retry fresh, with the briefing and the correction, when its Gate's session was lost (osg-01)", async () => {
    const p = await project();
    team([
      () => {
        claude.forgetSessions();
        return { status: "succeeded", summary: "Looks fine." };
      },
      approve("Fine now."),
    ]);

    const run = await autopilotRun(p, { enabled: true, directives: "Be strict about tests." });

    expect(run.state).toBe("approved");
    const [, lost, fresh] = orchestratorCalls();
    expect(lost!.session).toEqual({ resume: expect.any(String) });
    expect(fresh!.session).toEqual({ start: true });
    expect(fresh!.prompt).toBe(lost!.prompt);
    for (const text of ["not valid", "Be strict about tests.", "Earlier decisions in this Run"]) expect(fresh!.prompt).toContain(text);
  });

  it("lets a human decision win over a decision the Orchestrator is still working on", async () => {
    const p = await project();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    team([
      async () => {
        await held;
        return { status: "succeeded", summary: JSON.stringify(reject("Too late.")) };
      },
    ]);
    const started = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it.", autopilot: { enabled: true } } as any);
    await until(async () => {
      expect(orchestratorCalls()).toHaveLength(1);
    });
    const [gate] = (await forge.getRun(started.id)).gates;

    await forge.decideGate({ gateId: gate!.id, action: "approve" });
    release();
    await forge.whenIdle();

    const run = await forge.getRun(started.id);
    expect(run.state).toBe("approved");
    expect(finalGates(run)).toMatchObject([{ decision: "approve", decidedBy: "human" }]);
  });
});

describe("Orchestrator scope check with Directives", () => {
  it("includes the touched files and scope instruction at a final Gate with non-empty Directives", async () => {
    const p = await project();
    claude.use(
      withOrchestrator((step: StepRequest): StepResult | void => {
        if (step.instructions.includes("You are the Reviewer")) return { status: "succeeded", summary: "Summary: It fixes the bug.\n\nFindings:\n- None.\n\nDoubts: None.\n\nVerdict: pass" };
        writeFileSync(join(step.cwd, "fix.txt"), `fix\n`);
        writeFileSync(join(step.cwd, ".forgequor", "review-brief.md"), "What the Developer did.\n");
      }, [approve()]),
    );

    await autopilotRun(p, { enabled: true, directives: "Display only: do not change what the Runner emits or what is stored." });

    const call = orchestratorCalls()[0]!;
    expect(call.prompt).toContain("fix.txt");
    expect(call.prompt).toContain("Files this change touches:");
    // (a) compare files and nature of change against every scope constraint
    expect(call.prompt).toContain("scope constraint");
    expect(call.prompt).toContain("nature of the change");
    // (b) reject naming file and Directive
    expect(call.prompt).toContain("name the file");
    expect(call.prompt).toContain("Directive");
    // (c) hand_back when Review Brief convincingly justifies
    expect(call.prompt).toContain("convincingly justifies");
    // (d) never approve silently
    expect(call.prompt).toContain("Never approve silently");
    // (e) reasoning must name each Directive
    expect(call.prompt).toContain("reasoning must name");
  });

  it("omits the touched-files block at a final Gate when Directives are empty", async () => {
    const p = await project();
    team([approve()]);

    await autopilotRun(p);

    const call = orchestratorCalls()[0]!;
    expect(call.prompt).not.toContain("Files this change touches:");
    expect(call.prompt).not.toContain("scope constraint");
  });

  it("shows (none) when the branch is clean against the base, and still carries the scope instruction", async () => {
    const p = await project();
    claude.use(
      withOrchestrator((step: StepRequest): StepResult | void => {
        if (step.instructions.includes("You are the Reviewer")) return { status: "succeeded", summary: "Summary: Clean.\n\nFindings:\n- None.\n\nDoubts: None.\n\nVerdict: pass" };
        // Developer writes only inside .forgequor/ — excluded from git, never committed.
        writeFileSync(join(step.cwd, ".forgequor", "review-brief.md"), "No changes made.\n");
      }, [approve()]),
    );

    await autopilotRun(p, { enabled: true, directives: "Display only: do not change what the Runner emits or what is stored." });

    const call = orchestratorCalls()[0]!;
    expect(call.prompt).toContain("Files this change touches:");
    expect(call.prompt).toContain("(none)");
    expect(call.prompt).toContain("scope constraint");
  });
});

describe("launching on Autopilot", () => {
  const refused = async (autopilot: unknown) => {
    const p = await project();
    return forge.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it.", autopilot } as any);
  };

  it("refuses a Gate kind that does not exist", async () => {
    await expect(refused({ enabled: true, keepHuman: ["party"] })).rejects.toThrow(/"party" is not a Gate kind/);
  });

  it("refuses a cap that is not a positive whole number", async () => {
    await expect(refused({ enabled: true, maxRejections: 0 })).rejects.toThrow(/maxRejections/);
    await expect(refused({ enabled: true, maxTurns: 1.5 })).rejects.toThrow(/maxTurns/);
  });

  it("refuses settings that are not an object, and Directives that are not text", async () => {
    await expect(refused("yes")).rejects.toThrow(/autopilot/);
    await expect(refused({ enabled: true, directives: 42 })).rejects.toThrow(/directives/);
  });

  it("starts a Run that is not on Autopilot when it is switched off", async () => {
    const p = await project();
    team([approve()]);
    const started = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it.", autopilot: { enabled: false, directives: "ignored" } } as any);
    await forge.whenIdle();
    expect((await forge.getRun(started.id)).autopilot).toBeNull();
  });

  it("lists the Orchestrator among the Team's seats: Claude, Sonnet, high effort", async () => {
    const seat = (await forge.team()).seats.find((s) => s.seat === "orchestrator");
    expect(seat).toMatchObject({ runner: { value: "claude", source: "default" }, model: { value: "sonnet", source: "default" }, effort: { value: "high", source: "default" } });
  });
});

describe("Take over", () => {
  /** A Run whose Orchestrator is still working on the final Gate: `release` lets its answer come, `calls` is what it was given. */
  async function inDecision(p: Project, late: Record<string, unknown> = reject("Too late.")) {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let stopped = false;
    team([
      async (step) => {
        step.signal?.addEventListener("abort", () => (stopped = true));
        await held;
        return { status: "succeeded", summary: JSON.stringify(late) };
      },
    ]);
    const started = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it.", autopilot: { enabled: true } } as any);
    await until(async () => {
      expect(orchestratorCalls()).toHaveLength(1);
    });
    return { id: started.id, release, wasStopped: () => stopped };
  }

  it("turns Autopilot off, stops the decision in progress and leaves the Gate waiting for the human, who is told", async () => {
    const p = await project();
    const { id, release, wasStopped } = await inDecision(p);
    expect(notifier.sent).toEqual([]);

    const taken = await forge.takeOverRun(id);

    expect(taken.autopilot).toBeNull();
    expect(taken.state).toBe("waiting");
    expect(wasStopped()).toBe(true);
    expect(finalGates(taken)).toMatchObject([{ decision: null, decidedBy: "human", handedBack: null }]);
    expect(notifier.sent.map((n) => n.message)).toEqual([`Run #${id} "${taken.title}": final Gate open`]);
    expect((await forge.listOpenGates()).filter((g) => g.runId === id).map((g) => g.id)).toEqual([finalGates(taken)[0]!.id]);
    release();
    await forge.whenIdle();
  });

  it("discards an answer that comes late, even from an Orchestrator that ignored the stop", async () => {
    const p = await project();
    const { id, release } = await inDecision(p, approve("Late."));
    await forge.takeOverRun(id);

    release();
    await forge.whenIdle();

    const run = await forge.getRun(id);
    expect(run.state).toBe("waiting");
    expect(finalGates(run)).toMatchObject([{ decision: null, decidedBy: "human", handedBack: null }]);
    expect(notifier.sent).toHaveLength(1);
  });

  it("lets the human decide the Gate, and opens the later Gates for the human too", async () => {
    const p = await project();
    const { id, release } = await inDecision(p);
    const taken = await forge.takeOverRun(id);

    await forge.decideGate({ gateId: finalGates(taken)[0]!.id, action: "reject", feedback: "Cover the second jump." });
    release();
    await forge.whenIdle();

    const run = await forge.getRun(id);
    expect(run.state).toBe("waiting");
    expect(run.iteration).toBe(2);
    expect(finalGates(run).map((g) => [g.decision, g.decidedBy])).toEqual([["reject", "human"], [null, "human"]]);
    expect(orchestratorCalls()).toHaveLength(1);
    expect(notifier.sent.map((n) => n.message)).toEqual([expect.stringContaining("final Gate open"), expect.stringContaining("final Gate open")]);
    await forge.decideGate({ gateId: finalGates(run)[1]!.id, action: "approve" });
    // The human is the one merging and deciding: no "waiting for your merge" notification either.
    expect(notifier.sent).toHaveLength(2);
    expect(await forge.getRun(id)).toMatchObject({ state: "approved" });
  });

  it("does not tell the human again about a Gate they were already told about", async () => {
    const p = await project();
    team([approve()]);
    const kept = await autopilotRun(p, { enabled: true, keepHuman: ["final"] });
    expect(notifier.sent).toHaveLength(1);

    const taken = await forge.takeOverRun(kept.id);

    expect(taken.autopilot).toBeNull();
    expect(notifier.sent).toHaveLength(1);
    expect(orchestratorCalls()).toHaveLength(0);
  });

  it("is refused for an unknown Run, a Run not on Autopilot, a Run that ended, and a second time", async () => {
    const p = await project();
    team([approve()]);
    await expect(forge.takeOverRun(999999)).rejects.toBeInstanceOf(RunNotFoundError);

    const plain = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it." });
    await forge.whenIdle();
    await expect(forge.takeOverRun(plain.id)).rejects.toBeInstanceOf(RunStateError);

    const { id, release } = await inDecision(p);
    await forge.takeOverRun(id);
    await expect(forge.takeOverRun(id)).rejects.toBeInstanceOf(RunStateError);
    release();
    await forge.whenIdle();

    const delegated = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it.", autopilot: { enabled: true, keepHuman: ["final"] } } as any);
    await forge.whenIdle();
    await forge.abandonRun(delegated.id);
    await expect(forge.takeOverRun(delegated.id)).rejects.toBeInstanceOf(RunStateError);
  });

  it("keeps the Delegated Decisions made before it in the Gate history", async () => {
    const p = await project();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    team([reject("Add a test."), async () => (await held, { status: "succeeded", summary: JSON.stringify(approve()) })]);
    const started = await forge.startRun({ projectId: p.id, workflow: "bugfix", task: "Fix it.", autopilot: { enabled: true } } as any);
    await until(async () => {
      expect(orchestratorCalls()).toHaveLength(2);
    });

    const taken = await forge.takeOverRun(started.id);
    release();
    await forge.whenIdle();

    expect(finalGates(await forge.getRun(started.id)).map((g) => [g.decision, g.decidedBy])).toEqual([["reject", "orchestrator"], [null, "human"]]);
    expect(taken.takenOverAt).toBeInstanceOf(Date);
  });
});

describe("tests that leave their sandbox (ap-09)", () => {
  /** The case of Run #9: a unit test that ran a real `git ls-remote` over SSH, seen by the Reviewer. */
  const LEAKY = "tests/forge/workspace.test.ts:57 - \"reads the default branch via git ls-remote\" runs a real git ls-remote over SSH to github.com";

  it("tells the Reviewer what a test may not do, and to ask for changes naming it", async () => {
    const p = await project();
    team([approve()]);

    await autopilotRun(p);

    const reviewer = claude.steps.find((s) => s.instructions.includes("You are the Reviewer"))!;
    for (const words of ["network", "real time", "temporary folder", "only passes because a remote is missing", "Verdict: changes requested", "naming the test"]) {
      expect(reviewer.instructions).toContain(words);
    }
    // What the suite legitimately does is said to be fine, so a Reviewer does not reject it.
    for (const allowed of ["local bare remote", "test database", "bounded poll", "opt-in smoke tests"]) expect(reviewer.instructions).toContain(allowed);
  });

  it("tells the Orchestrator at every final Gate, Directives or not, to reject such a test by name or hand back when unsure", async () => {
    const p = await project();
    team([approve()]);

    await autopilotRun(p);

    const prompt = orchestratorCalls()[0]!.prompt;
    for (const words of ["network", "real time", "temporary folder", "only passes because a remote is missing", "reject", "naming the test", "hand_back"]) {
      expect(prompt).toContain(words);
    }
  });

  it("ends in a rejection naming the test when the Review shows one", async () => {
    const p = await project();
    claude.use(
      withOrchestrator((step: StepRequest): StepResult | void => {
        if (step.instructions.includes("You are the Reviewer")) {
          return { status: "succeeded", summary: `Summary: It fixes the bug.\n\nFindings:\n- None.\n\nDoubts: ${LEAKY}.\n\nVerdict: pass` };
        }
        writeFileSync(join(step.cwd, "fix.txt"), `fix ${claude.steps.length}\n`);
      }, [
        // The scripted Orchestrator follows its instructions: a test named in the evidence as leaving its sandbox is rejected by name.
        (step: StepRequest) => ({
          status: "succeeded",
          summary: JSON.stringify(
            step.prompt.includes("ls-remote") && step.prompt.includes("must not open a network connection")
              ? { action: "reject", feedback: "Make tests/forge/workspace.test.ts \"reads the default branch via git ls-remote\" use the bare remote, not github.com.", reasoning: "A unit test reaches the network." }
              : approve(),
          ),
        }),
        approve(),
      ]),
    );

    const run = await autopilotRun(p);

    expect(finalGates(run)[0]).toMatchObject({ decision: "reject", decidedBy: "orchestrator", feedback: expect.stringContaining("tests/forge/workspace.test.ts") });
    expect(run.state).toBe("approved");
  });
});
