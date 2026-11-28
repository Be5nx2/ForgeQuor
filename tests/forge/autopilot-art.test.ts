import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createForge, type Forge, type Project, type RunDetail } from "../../src/forge/forge.js";
import type { AssetRequest } from "../../src/forge/assets.js";
import type { StepRequest, StepResult } from "../../src/runner/runner.js";
import { createTestDatabase } from "../harness/database.js";
import { createFakeCodeHost } from "../harness/fake-codehost.js";
import { createFakeNotifier } from "../harness/fake-notifier.js";
import { createFakeRunner, isOrchestrator, withOrchestrator, type OrchestratorAnswer } from "../harness/fake-runner.js";
import { createRepoWithBareRemote } from "../harness/git.js";
import { makePng } from "../harness/png.js";

/** Art Runs and duo reviews on Autopilot, through the Forge core: scripted Orchestrator, fake Artist, real git and PostgreSQL. */

let pool: pg.Pool;
let drop: () => Promise<void>;
let worktrees: string;
let forge: Forge;
let duoForge: Forge;
const claude = createFakeRunner();
const artist = createFakeRunner();
const codex = createFakeRunner();
const codeHost = createFakeCodeHost();
const notifier = createFakeNotifier();
const cleanups: Array<() => void> = [];
let counter = 0;

beforeAll(async () => {
  const db = await createTestDatabase();
  drop = db.drop;
  pool = db.pool;
  worktrees = mkdtempSync(join(tmpdir(), "forgequor-autopilot-art-"));
  forge = createForge({ pool, runner: claude, artistRunner: artist, codeHost, worktreesRoot: worktrees, notifier });
  // Reviewer B sits on the Codex seat, which is the artist Runner here.
  duoForge = createForge({ pool, runner: claude, artistRunner: codex, codeHost, worktreesRoot: worktrees, notifier });
});
afterAll(async () => {
  await Promise.all([forge.whenIdle(), duoForge.whenIdle()]);
  await drop();
  rmSync(worktrees, { recursive: true, force: true });
});
afterEach(() => {
  for (const r of [claude, artist, codex]) {
    r.use(() => {});
    r.steps.length = 0;
    r.sessions.clear();
  }
  codeHost.pullRequests.length = 0;
  notifier.sent.length = 0;
  cleanups.splice(0).forEach((c) => c());
});

const OLD = "assets/art/sprites/hero-idle.png";

async function project(files: Record<string, string> = {}): Promise<Project> {
  const { repo, remote } = createRepoWithBareRemote({ remote: `git@github.com:acme/autopilot-art-${++counter}.git` });
  cleanups.push(repo.cleanup, remote.cleanup);
  remote.advance("docs/ART_DIRECTION.md", "# Art Direction\n\nChunky pixel art, warm light.\n");
  for (const [file, content] of Object.entries(files)) remote.advance(file, content);
  const registered = await forge.registerProject({ path: repo.path });
  remote.pointOriginAtBare();
  return registered;
}

const hero: AssetRequest = { name: "Hero Idle", kind: "sprite", description: "The hero standing still, facing right.", width: 16, height: 16 };
const grass: AssetRequest = { name: "grass", kind: "tile", description: "A plain grass tile.", width: 32, height: 32 };

const targetOf = (step: StepRequest) => /Target path: (\S+)/.exec(step.prompt)![1]!;
/** The Artist draws every Asset it is asked for, at the right size. */
function draw(step: StepRequest) {
  const m = /Image size: (\d+)x(\d+)/.exec(step.prompt)!;
  const file = join(step.cwd, targetOf(step));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, makePng(Number(m[1]), Number(m[2])));
}

/** What the Orchestrator reads of an Asset in its prompt: its id, by name. */
const idOf = (step: StepRequest, name: string) => Number(new RegExp(`Asset (\\d+) "${name}"`).exec(step.prompt)![1]);
/** A verdict set for the Assets the prompt lists, from what to say about each by name ("approve" or a Feedback to reject with). */
const verdictsFor = (verdicts: Record<string, string>): OrchestratorAnswer => (step) => ({
  status: "succeeded",
  summary: JSON.stringify({
    action: "judge",
    verdicts: Object.entries(verdicts).map(([name, v]) => (v === "approve" ? { assetId: idOf(step, name), action: "approve" } : { assetId: idOf(step, name), action: "reject", feedback: v })),
    reasoning: "Judged each Asset against its request and the Art Direction.",
  }),
});

function team(answers: OrchestratorAnswer[]) {
  claude.use(withOrchestrator(() => {}, answers));
  artist.use(draw);
}

async function artRun(p: Project, requests: AssetRequest[] = [hero], autopilot: Record<string, unknown> = { enabled: true }): Promise<RunDetail> {
  const started = await forge.startRun({ projectId: p.id, workflow: "assets", assets: requests, autopilot } as any);
  await forge.whenIdle();
  return forge.getRun(started.id);
}

const calls = () => claude.steps.filter(isOrchestrator);
const assetGates = (r: RunDetail) => r.gates.filter((g) => g.kind === "asset");
const open = (r: RunDetail) => r.gates.find((g) => !g.decidedAt);

describe("an assets Run on Autopilot", () => {
  it("reaches Approved with no human decision, the Orchestrator judging every Asset at once", async () => {
    const p = await project();
    team([verdictsFor({ "Hero Idle": "approve", grass: "approve" })]);

    const run = await artRun(p, [hero, grass]);

    expect(run.state).toBe("approved");
    expect(assetGates(run)).toMatchObject([{ decision: "approve", decidedBy: "orchestrator", reasoning: "Judged each Asset against its request and the Art Direction.", handedBack: null }]);
    expect(assetGates(run)[0]!.verdicts.map((v) => v.verdict)).toEqual(["approve", "approve"]);
    expect(run.assets.map((a) => a.status)).toEqual(["approved", "approved"]);
    expect(codeHost.pullRequests).toHaveLength(1);
    expect(notifier.sent.map((n) => n.message)).toEqual([`Run #${run.id} "${run.title}": approved, waiting for your merge`]);
  });

  it("shows the Orchestrator each pending Asset next to its request, the Art Direction and its Checks, and the images", async () => {
    const p = await project();
    team([verdictsFor({ "Hero Idle": "approve", grass: "approve" })]);

    const run = await artRun(p, [hero, grass]);

    const [call] = calls();
    expect(call!.readonly).toBe(true);
    expect(call!.prompt).toContain("The hero standing still, facing right.");
    expect(call!.prompt).toContain("A plain grass tile.");
    expect(call!.prompt).toContain("Chunky pixel art, warm light.");
    expect(call!.prompt).toMatch(/Asset Checks?: passed/i);
    expect(call!.prompt).toContain("assets/art/sprites/hero-idle.png");
    expect(call!.prompt).toContain('"action": "judge"');
    expect(call!.prompt).not.toContain('"action": "abandon"');
    // Runners that take images are given them; the others read the paths the prompt names.
    expect(call!.images!.map((i) => i.replace(/^.*\/(assets\/.*)$/, "$1"))).toEqual(["assets/art/sprites/hero-idle.png", "assets/art/tiles/grass.png"]);
    expect(run.worktreePath).toBeTruthy();
  });

  it("also shows the Asset it replaces", async () => {
    const p = await project({ [OLD]: "old art" });
    team([verdictsFor({ "Hero Idle": "approve" })]);
    // The fixture of the old art is text, and only real images are shown: the Artist's step swaps in a PNG, as the real art would be.
    artist.use((step) => {
      draw(step);
      const copy = /at (\.forgequor\/assets\/replaced\/\d+\.png)/.exec(step.prompt);
      if (copy) writeFileSync(join(step.cwd, copy[1]!), makePng(16, 16));
    });

    await artRun(p, [{ ...hero, replace: true }]);

    const [call] = calls();
    expect(call!.prompt).toMatch(/replac/i);
    expect(call!.images!.some((i) => i.includes(".forgequor/assets/replaced"))).toBe(true);
    expect(call!.images!.some((i) => i.endsWith(OLD))).toBe(true);
  });

  it("refuses a partial verdict set and asks again, once, saying which Asset is missing", async () => {
    const p = await project();
    team([verdictsFor({ "Hero Idle": "approve" }), verdictsFor({ "Hero Idle": "approve", grass: "approve" })]);

    const run = await artRun(p, [hero, grass]);

    expect(calls()).toHaveLength(2);
    expect(calls()[1]!.prompt).toContain("Your answer is not valid");
    expect(calls()[1]!.prompt).toMatch(/grass/);
    expect(run.state).toBe("approved");
    expect(assetGates(run)).toMatchObject([{ decidedBy: "orchestrator", handedBack: null }]);
  });

  it("hands the Gate back when the verdicts stay incomplete, or reject without Feedback, or name an unknown Asset", async () => {
    const p = await project();
    team([verdictsFor({ "Hero Idle": "approve" })]);

    const run = await artRun(p, [hero, grass]);

    expect(run.state).toBe("waiting");
    expect(open(run)).toMatchObject({ kind: "asset", handedBack: { reason: "invalid_decision" } });
    expect(notifier.sent.map((n) => n.message)).toEqual([`Run #${run.id} "${run.title}": asset Gate open (the Orchestrator handed it back)`]);
  });

  it("redoes a rejected Asset with the Orchestrator's own Feedback, and judges the new version again", async () => {
    const p = await project();
    team([verdictsFor({ "Hero Idle": "Make the hero taller.", grass: "approve" }), verdictsFor({ "Hero Idle": "approve" })]);

    const run = await artRun(p, [hero, grass]);

    expect(run.state).toBe("approved");
    expect(assetGates(run).map((g) => [g.decision, g.decidedBy])).toEqual([["reject", "orchestrator"], ["approve", "orchestrator"]]);
    expect(assetGates(run)[0]!.verdicts).toMatchObject([{ verdict: "reject", feedback: "Make the hero taller." }, { verdict: "approve", feedback: null }]);
    const redraws = artist.steps.filter((s) => s.prompt.includes("Make the hero taller."));
    expect(redraws).toHaveLength(1);
    expect(redraws[0]!.prompt).toContain("Hero Idle");
    // Only the rejected Asset is redone, and the Orchestrator now judges only it, seeing the earlier Feedback.
    expect(artist.steps).toHaveLength(3);
    expect(calls()[1]!.prompt).not.toContain('Asset 0 "grass"');
    expect(calls()[1]!.prompt).toContain("Make the hero taller.");
    expect(calls()[1]!.prompt).toContain("1 of 3");
  });

  it("hands the Gate back, with the history, when it would reject past the cap", async () => {
    const p = await project();
    team([verdictsFor({ "Hero Idle": "Too short." }), verdictsFor({ "Hero Idle": "Still too short." })]);

    const run = await artRun(p, [hero], { enabled: true, maxRejections: 1 });

    expect(run.state).toBe("waiting");
    expect(assetGates(run).map((g) => g.decision)).toEqual(["reject", null]);
    expect(open(run)).toMatchObject({ kind: "asset", handedBack: { reason: "cap_reached" } });
    expect(open(run)!.handedBack!.recommendation).toContain("Too short.");
    expect(open(run)!.handedBack!.recommendation).toContain("Still too short.");
  });

  it("leaves the Asset Gate to the human when they kept it", async () => {
    const p = await project();
    team([verdictsFor({ "Hero Idle": "approve" })]);

    const run = await artRun(p, [hero], { enabled: true, keepHuman: ["asset"] });

    expect(run.state).toBe("waiting");
    expect(calls()).toHaveLength(0);
    expect(open(run)).toMatchObject({ kind: "asset", handedBack: null });
  });

  it("hands the Gate back when the Orchestrator has no logical recommendation, never abandoning", async () => {
    const p = await project();
    team([{ action: "hand_back", reason: "no_recommendation", recommendation: "Taste call: I would keep it, but the Directives are silent." }]);

    const run = await artRun(p);

    expect(open(run)).toMatchObject({ kind: "asset", handedBack: { reason: "no_recommendation", recommendation: expect.stringContaining("Taste call") } });
    expect(run.state).toBe("waiting");
  });

  it("does not accept an abandon", async () => {
    const p = await project();
    team([{ action: "abandon", reasoning: "Hopeless." }, verdictsFor({ "Hero Idle": "approve" })]);

    const run = await artRun(p);

    expect(calls()[1]!.prompt).toMatch(/not yours to decide/);
    expect(run.state).toBe("approved");
  });
});

describe("a Consolidator disagreement on Autopilot", () => {
  const review = (verdict: string, body: string) => `${body}\n\nVerdict: ${verdict}`;
  const disagreement = review("disagreement", "Summary: The Reviewers disagree about the flag.\n\nFindings:\n- None.\n\nDoubts: Whether the flag is in scope.\n\nRecommendation: Keep the double jump behind the flag, as Reviewer B says.");
  const pass = review("pass", "Summary: Checked both Reviews against the code.\n\nFindings:\n- None.\n\nDropped: None.\n\nDoubts: None.");

  /** The Developer works, Reviewer A passes, Reviewer B asks for changes, the Consolidator disagrees once and then passes. */
  function duo(answers: OrchestratorAnswer[]) {
    let c = 0;
    claude.use(
      withOrchestrator((step: StepRequest): StepResult | void => {
        if (step.instructions.includes("You are the Reviewer")) return { status: "succeeded", summary: review("pass", "Summary: A is fine with it.") };
        if (step.instructions.includes("You are the Consolidator")) return { status: "succeeded", summary: c++ === 0 ? disagreement : pass };
        writeFileSync(join(step.cwd, "fix.txt"), `fix ${claude.steps.length}\n`);
        writeFileSync(join(step.cwd, ".forgequor", "review-brief.md"), "What the Developer did.\n");
      }, answers),
    );
    codex.use(() => ({ status: "succeeded", summary: review("changes requested", "Summary: B wants the flag.\n\nFindings:\n- fix.txt:1 - needs the flag.") }));
  }
  async function duoRun(p: Project, autopilot: Record<string, unknown> = { enabled: true }): Promise<RunDetail> {
    const f = duoForge;
    const started = await f.startRun({ projectId: p.id, workflow: "bugfix", task: "The player cannot jump twice.", review: "duo", autopilot } as any);
    await f.whenIdle();
    return f.getRun(started.id);
  }
  const approve = { action: "approve", reasoning: "Reviewer B's flag is out of scope for this bug; A is right." };
  const finalApprove = { action: "approve", reasoning: "Checks green, brief honest." };

  it("chooses a side, with its reasoning, and the Run reaches Approved", async () => {
    const p = await project();
    duo([approve, finalApprove]);

    const run = await duoRun(p);

    expect(run.state).toBe("approved");
    expect(run.gates.map((g) => [g.kind, g.decision, g.decidedBy])).toEqual([["review", "approve", "orchestrator"], ["final", "approve", "orchestrator"]]);
    expect(run.gates[0]!.reasoning).toContain("out of scope");
    expect(notifier.sent.map((n) => n.message)).toEqual([`Run #${run.id} "${run.title}": approved, waiting for your merge`]);
  });

  it("reads the Reviews and the Consolidator's recommendation, and is offered approve and reject only", async () => {
    const p = await project();
    duo([approve, finalApprove]);

    await duoRun(p);

    const [call] = calls();
    expect(call!.prompt).toContain("Keep the double jump behind the flag");
    expect(call!.prompt).toContain("B wants the flag.");
    expect(call!.prompt).toContain('"action": "reject"');
    expect(call!.prompt).not.toContain('"action": "abandon"');
  });

  it("sends the Developer back with its Feedback when it sides with the change request", async () => {
    const p = await project();
    duo([{ action: "reject", feedback: "Put the double jump behind the flag.", reasoning: "B is right: the task names the flag." }, finalApprove]);

    const run = await duoRun(p);

    expect(run.state).toBe("approved");
    expect(run.gates.slice(0, 1)).toMatchObject([{ kind: "review", decision: "reject", feedback: "Put the double jump behind the flag.", decidedBy: "orchestrator" }]);
    expect(claude.steps.filter((s) => !isOrchestrator(s) && !s.instructions.includes("Reviewer") && !s.instructions.includes("Consolidator"))).toHaveLength(2);
  });

  it("hands the Gate back, never abandoning, when it cannot choose", async () => {
    const p = await project();
    duo([{ action: "hand_back", reason: "abandon_suggested", recommendation: "Both Reviews are about a different bug; I would abandon this Run." }]);

    const run = await duoRun(p);

    expect(run.state).toBe("waiting");
    expect(open(run)).toMatchObject({ kind: "review", handedBack: { reason: "abandon_suggested" } });
  });
});
