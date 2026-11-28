import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createForge, type Forge, type Gate, type Project, type RunDetail } from "../../src/forge/forge.js";
import type { StepRequest, StepResult } from "../../src/runner/runner.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeNotifier } from "../harness/fake-notifier.js";
import { createFakeRunner, isOrchestrator, withOrchestrator, type OrchestratorAnswer } from "../harness/fake-runner.js";
import { createRepoWithBareRemote } from "../harness/git.js";

/** A `feature` Run on Autopilot: the Orchestrator answers the Griller and judges the spec, through the Forge core with a scripted Orchestrator and Griller. */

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

const isGriller = (s: StepRequest) => s.instructions.includes("You are the Griller");
const isSpecWriter = (s: StepRequest) => s.instructions.includes("You are the Spec Writer");
const isArchitect = (s: StepRequest) => s.instructions.includes("You are the Architect");
const isReviewer = (s: StepRequest) => s.instructions.includes("You are the Reviewer") || s.instructions.includes("You are the Consolidator");
const SPEC = "docs/specs/let-the-player-jump-twice.md";
const passing: StepResult = { status: "succeeded", summary: "Summary: Fine.\n\nFindings:\n- None.\n\nDoubts: None.\n\nVerdict: pass" };

const questions = (body = "1. What should the double jump feel like? (My recommendation: a short hop.)") => `Kind: questions\n\n${body}`;
const summary = (body = "Build a double jump: a second jump in mid-air, once per fall.") => `Kind: summary\n\n${body}`;

/** What each Griller turn says, in turn (the last repeats); every other Agent just does its part. */
function agents(griller: string[]) {
  let n = 0;
  return (step: StepRequest): StepResult | void => {
    if (isReviewer(step)) return passing;
    if (isArchitect(step)) {
      mkdirSync(join(step.cwd, ".forgequor"), { recursive: true });
      writeFileSync(join(step.cwd, ".forgequor", "implementation-plan.md"), "The plan.\n");
      return;
    }
    if (isSpecWriter(step)) {
      mkdirSync(join(step.cwd, "docs/specs"), { recursive: true });
      writeFileSync(join(step.cwd, SPEC), `# Double jump\n\nThe spec, take ${claude.steps.filter(isSpecWriter).length}.\n`);
      return;
    }
    if (isGriller(step)) return { status: "succeeded", summary: griller[Math.min(n++, griller.length - 1)]! };
    writeFileSync(join(step.cwd, "jump.txt"), `jump ${claude.steps.length}\n`);
    writeFileSync(join(step.cwd, ".forgequor", "review-brief.md"), "What the Developer did.\n");
  };
}

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  pool = db.pool;
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-autopilot-conversation-"));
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
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/autopilot-conversation-${++counter}.git` });
  cleanups.push(repo.cleanup, remote.cleanup);
  const registered = await forge.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  return registered;
}

/** Plays the Agents with `griller`'s turns and the Orchestrator with `answers`, then launches a `feature` Run on Autopilot. */
async function featureRun(griller: string[], answers: OrchestratorAnswer[], autopilot: Record<string, unknown> = {}): Promise<RunDetail> {
  claude.use(withOrchestrator(agents(griller), answers));
  const p = await project();
  const started = await forge.startRun({ projectId: p.id, workflow: "feature", task: "Let the player jump twice.", review: "solo", autopilot: { enabled: true, ...autopilot } } as any);
  await forge.whenIdle();
  return forge.getRun(started.id);
}

const answer = (message = "1. A short hop, as you recommend.", reasoning = "The Griller's recommendation is logical.") => ({ action: "answer", message, reasoning });
const confirm = (reasoning = "The summary covers what we agreed.") => ({ action: "confirm", reasoning });
const approve = (reasoning = "It holds.") => ({ action: "approve", reasoning });
const reject = (feedback = "Say what happens on a ledge.", reasoning = "The spec forgets ledges.") => ({ action: "reject", feedback, reasoning });
const handBack = (recommendation = "I would go with a short hop, but it is a design call.") => ({ action: "hand_back", reason: "no_recommendation", recommendation });

const orchestratorCalls = () => claude.steps.filter(isOrchestrator);
const gatesOf = (r: RunDetail, kind: Gate["kind"]) => r.gates.filter((g) => g.kind === kind);
const open = (r: RunDetail) => r.gates.find((g) => !g.decidedAt)!;
const transcript = (r: RunDetail) => readFileSync(join(r.worktreePath!, ".forgequor", "grilling.md"), "utf8");

describe("a feature Run on Autopilot", () => {
  it("goes from a subject to its pull request with the Orchestrator answering the Griller and judging the spec", async () => {
    const run = await featureRun([questions(), summary()], [answer(), confirm(), approve(), approve("The Review passed.")]);

    expect(run.state).toBe("approved");
    expect(run.prUrl).not.toBeNull();
    expect(codeHost.pullRequests).toHaveLength(1);
    const decided = run.gates.map((g) => `${g.kind}:${g.decision}:${g.decidedBy}`);
    expect(decided).toEqual(["conversation:answer:orchestrator", "conversation:confirm:orchestrator", "spec:approve:orchestrator", "final:approve:orchestrator"]);
    // The human was told once: the Run waits for their merge.
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]!.message).toContain("waiting for your merge");
  });

  it("sends the Orchestrator's answer to the Griller and shows who answered each turn", async () => {
    const run = await featureRun([questions(), summary()], [answer("1. A short hop. Nothing fancier."), confirm(), approve(), approve()]);

    const grillers = claude.steps.filter(isGriller);
    expect(grillers).toHaveLength(2);
    expect(grillers[1]!.prompt).toContain("1. A short hop. Nothing fancier.");
    expect(run.conversation.map((t) => `${t.author}:${t.kind}:${t.answeredBy}`)).toEqual(["agent:questions:null", "human:answer:orchestrator", "agent:summary:null", "human:confirm:orchestrator"]);
    expect(transcript(run)).toMatch(/### Answer \(the Orchestrator, for the human\)\n\n> 1\. A short hop\. Nothing fancier\./);
    expect(transcript(run)).toContain("### Answer (the Orchestrator, for the human)\n\nConfirmed.");
  });

  it("gives the Orchestrator the Directives, the Griller's recommended answer and the conversation", async () => {
    await featureRun([questions("1. Should the jump be buffered? (My recommendation: yes, 100 ms.)"), summary()], [answer(), confirm(), approve(), approve()], { directives: "Never touch the physics tick." });

    const [first, second] = orchestratorCalls();
    expect(first!.prompt).toContain("Never touch the physics tick.");
    expect(first!.prompt).toContain("Should the jump be buffered? (My recommendation: yes, 100 ms.)");
    expect(first!.prompt).toContain("A conversation Gate is open");
    // The summary Gate offers confirming: the Orchestrator is told so, and told the conversation so far.
    expect(second!.prompt).toContain(`"action": "confirm"`);
    expect(second!.prompt).toContain("A short hop, as you recommend.");
    // Its one session is resumed for the next decision.
    expect(second!.session).toEqual({ resume: expect.any(String) });
  });

  it("hands a complex question with no logical recommendation back, then goes on answering what follows", async () => {
    const run0 = await featureRun([questions("1. Is the game a roguelike or a platformer? (No recommendation: it is your call.)"), questions("1. Fine, and the coyote time? (My recommendation: 80 ms.)"), summary()], [handBack(), answer("1. 80 ms."), confirm(), approve(), approve()]);

    expect(run0.state).toBe("waiting");
    const gate = open(run0);
    expect(gate).toMatchObject({ kind: "conversation", handedBack: { reason: "no_recommendation", recommendation: expect.stringContaining("design call") } });
    expect(notifier.sent.map((n) => n.message)).toEqual([expect.stringContaining("handed it back")]);

    // The human answers it as they always did; Autopilot stays on for what follows.
    await forge.decideGate({ gateId: gate.id, action: "answer", message: "A platformer." });
    await forge.whenIdle();
    const run = await forge.getRun(run0.id);
    expect(run.state).toBe("approved");
    expect(gatesOf(run, "conversation").map((g) => g.decidedBy)).toEqual(["human", "orchestrator", "orchestrator"]);
    expect(run.conversation.filter((t) => t.author === "human").map((t) => t.answeredBy)).toEqual(["human", "orchestrator", "orchestrator"]);
  });

  it("tells the Griller to conclude after the cap of delegated turns, then confirms its summary", async () => {
    const run = await featureRun([questions("1. A? (Recommended: a.)"), questions("1. B? (Recommended: b.)"), questions("1. C? (Recommended: c.)"), summary()], [answer("a"), answer("b"), answer("c"), confirm(), approve(), approve()], { maxTurns: 2 });

    expect(run.state).toBe("approved");
    const told = claude.steps.filter(isGriller).map((s) => s.prompt);
    expect(told).toHaveLength(4);
    expect(told[1]).not.toMatch(/conclude/i);
    expect(told[2]).not.toMatch(/conclude/i);
    expect(told[3]).toMatch(/conclude with your best summary/i);
    expect(told[3]).toContain("c");
    expect(gatesOf(run, "conversation").map((g) => `${g.decision}:${g.decidedBy}`)).toEqual(["answer:orchestrator", "answer:orchestrator", "answer:orchestrator", "confirm:orchestrator"]);
  });

  it("hands the Gate back when the Griller still asks after being told to conclude", async () => {
    const run = await featureRun([questions("1. A?"), questions("1. B?"), questions("1. C?"), questions("1. D?")], [answer("a"), answer("b"), answer("c")], { maxTurns: 2 });

    expect(run.state).toBe("waiting");
    expect(open(run)).toMatchObject({ kind: "conversation", handedBack: { reason: "cap_reached" } });
    // Nothing was asked of the Orchestrator for the fourth round.
    expect(orchestratorCalls()).toHaveLength(3);
  });

  it("hands a summary back rather than answering it once the cap is reached and the Orchestrator does not confirm", async () => {
    const run = await featureRun([questions("1. A?"), questions("1. B?"), summary("A summary the Orchestrator dislikes.")], [answer("a"), answer("b"), answer("more questions please")], { maxTurns: 2 });

    expect(run.state).toBe("waiting");
    // "answer" is not offered on a summary past the cap: the invalid answer is retried once, then the Gate is handed back.
    expect(open(run)).toMatchObject({ kind: "conversation", handedBack: { reason: "invalid_decision" } });
  });
});

describe("the spec Gate on Autopilot", () => {
  it("rejects the spec with Feedback so the Spec Writer redoes it, then approves", async () => {
    const run = await featureRun([summary()], [confirm(), reject("Say what happens on a ledge."), approve(), approve()]);

    expect(run.state).toBe("approved");
    expect(gatesOf(run, "spec").map((g) => `${g.decision}:${g.decidedBy}:${g.feedback ?? ""}`)).toEqual(["reject:orchestrator:Say what happens on a ledge.", "approve:orchestrator:"]);
    const writers = claude.steps.filter(isSpecWriter);
    expect(writers).toHaveLength(2);
    expect(writers[1]!.prompt).toContain("Say what happens on a ledge.");
    // What the Orchestrator read at the Gate is the spec.
    expect(orchestratorCalls()[1]!.prompt).toContain("The spec, take 1.");
  });

  it("hands the Gate back, with the history, when the Orchestrator would reject past the cap", async () => {
    const run = await featureRun([summary()], [confirm(), reject("First thing."), reject("Second thing.")], { maxRejections: 1 });

    expect(run.state).toBe("waiting");
    const gate = open(run);
    expect(gate).toMatchObject({ kind: "spec", handedBack: { reason: "cap_reached" } });
    expect(gate.handedBack!.recommendation).toContain("First thing.");
    expect(gate.handedBack!.recommendation).toContain("Second thing.");
    expect(gatesOf(run, "spec").filter((g) => g.decidedBy === "orchestrator")).toHaveLength(1);
  });

  it("leaves the spec to the human when they kept that Gate kind", async () => {
    const run = await featureRun([summary()], [confirm(), approve()], { keepHuman: ["spec"] });

    expect(run.state).toBe("waiting");
    expect(open(run)).toMatchObject({ kind: "spec", handedBack: null, decidedAt: null });
    expect(orchestratorCalls()).toHaveLength(1);
    expect(notifier.sent.map((n) => n.message)).toEqual([expect.stringContaining("spec Gate open")]);
  });
});
