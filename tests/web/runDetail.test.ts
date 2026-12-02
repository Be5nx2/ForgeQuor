import { describe, expect, it } from "vitest";
import type { RunDetail } from "../../web/src/api.js";
import { defaultSelection, itemsUnder, tabStatus, neighbour, orchestratorDeciding, railOf, remarksOf, resolveSelection, runnerLabel, stepLabel, stepViewOf } from "../../web/src/runDetail.js";

type Step = RunDetail["steps"][number];
const step = (id: string, type: Step["type"], detail: string | null, status: Step["status"], extra: Partial<Step> = {}): Step => ({
  id,
  type,
  detail,
  needs: [],
  iteration: 1,
  status,
  attempts: 0,
  onReject: null,
  maxAttempts: 3,
  rejections: 0,
  conditional: false,
  runner: null,
  ...extra,
});
const attempt = (stepId: string, name: string, runner: string, status: RunDetail["attempts"][number]["status"] = "succeeded") =>
  ({ id: Math.random(), iteration: 1, step: name, stepId, attempt: 1, runner, model: null, effort: null, assetId: null, status, startedAt: "", endedAt: null, summary: null, error: null, quotaResetsAt: null, eventLog: "" }) as RunDetail["attempts"][number];
const gate = (stepId: string | null, kind: RunDetail["gates"][number]["kind"]) =>
  ({ id: 1, runId: 1, iteration: 1, stepId, kind, reason: "r", evidence: null, actions: ["approve"], redo: null, feedback: null, verdicts: [], openedAt: "", decidedAt: null, decision: null, decidedBy: "human", reasoning: null, handedBack: null }) as RunDetail["gates"][number];
const review = (author: string, body: string, extra: Partial<RunDetail["reviews"][number]> = {}) =>
  ({ id: Math.random(), iteration: 1, stepId: "review", attempt: 1, author, verdict: "changes requested", body, final: false, createdAt: "", ...extra }) as RunDetail["reviews"][number];

function run(over: Partial<RunDetail> = {}): RunDetail {
  return {
    id: 1,
    iteration: 1,
    review: "duo",
    state: "waiting",
    steps: [step("dev", "agent", "developer", "done", { attempts: 2 }), step("review", "review", null, "running"), step("final", "gate", "final", "waiting")],
    attempts: [attempt("dev", "developer", "claude"), attempt("review", "reviewer-a", "claude"), attempt("review", "reviewer-b", "codex"), attempt("review", "consolidator", "claude")],
    gates: [],
    reviews: [],
    iterations: [{ number: 1, feedback: null }],
    conversation: [],
    checks: [],
    checksWaitingFor: null,
    assets: [],
    runNotes: [],
    ...over,
  } as unknown as RunDetail;
}

describe("stepLabel", () => {
  it.each([
    [step("g", "gate", "spec", "done"), "Spec Gate"],
    [step("s", "agent", "spec-writer", "done"), "Spec Writer"],
    [step("c", "checks", null, "done"), "Checks"],
    [step("p", "publish", null, "done"), "Open pull request"],
  ])("names %j", (s, label) => expect(stepLabel(s)).toBe(label));
});

describe("railOf", () => {
  it("lists each Step with its state, Iteration and Runner, the Agents of a review as sub-Steps", () => {
    const rail = railOf(run());
    expect(rail.map((r) => [r.key, r.sub, r.mark, r.runner])).toEqual([
      ["dev", false, "done", "claude"],
      ["review", false, "run", null],
      ["review/reviewer-a", true, "done", "claude"],
      ["review/reviewer-b", true, "done", "codex"],
      ["review/consolidator", true, "done", "claude"],
      ["final", false, "idle", null],
    ]);
    expect(rail[0]!.note).toBe("Iteration 1 · 2 passes");
    expect(rail[2]!.label).toBe("Reviewer A");
  });

  it("marks a running Checks Step waiting for another Run's Checks as waiting, naming that Run", () => {
    const steps = [step("dev", "agent", "developer", "done"), step("checks", "checks", null, "running")];
    const rail = railOf(run({ steps, checksWaitingFor: 7 }));
    expect(rail[1]!.mark).toBe("wait");
    expect(rail[1]!.status.label).toBe("Waiting for Run #7's Checks");
    expect(railOf(run({ steps, checksWaitingFor: null }))[1]!.mark).toBe("run");
  });

  it("marks the Step that opened an open Gate as waiting for the human", () => {
    const rail = railOf(run({ gates: [gate("review", "review")] }));
    expect(rail[1]!.mark).toBe("wait");
    expect(rail[1]!.status.label).toBe("Waiting for you");
  });

  it("calls the only Reviewer of a solo review just Reviewer", () => {
    const rail = railOf(run({ review: "solo", attempts: [attempt("review", "reviewer-a", "claude")] }));
    expect(rail.find((r) => r.sub)!.label).toBe("Reviewer");
  });

  it("marks a failed Step", () => {
    expect(railOf(run({ steps: [step("dev", "agent", "developer", "failed")] }))[0]!.mark).toBe("bad");
  });

  it("marks 'The Orchestrator is deciding…' when a running orchestrator attempt exists for the gate's Step", () => {
    const r = run({ gates: [gate("review", "review")], attempts: [attempt("review", "orchestrator", "claude", "running")] });
    const rail = railOf(r);
    expect(rail[1]!.mark).toBe("wait");
    expect(rail[1]!.status.label).toBe("The Orchestrator is deciding…");
  });

  it("still marks 'Waiting for you' when no orchestrator attempt is running for the gate", () => {
    const r = run({ gates: [gate("review", "review")] });
    expect(railOf(r)[1]!.status.label).toBe("Waiting for you");
  });

  it("marks 'Waiting for you' when the orchestrator attempt is not running (e.g. succeeded)", () => {
    const r = run({ gates: [gate("review", "review")], attempts: [attempt("review", "orchestrator", "claude", "succeeded")] });
    expect(railOf(r)[1]!.status.label).toBe("Waiting for you");
  });
});

describe("railOf, as \"What will happen\" reads", () => {
  // Run #23's feature Workflow, in its second Iteration, waiting at the final Gate.
  const feature = () =>
    run({
      steps: [
        step("griller", "conversation", "griller", "done", { runner: "claude" }),
        step("artist", "artist", null, "done", { conditional: true, runner: "codex" }),
        step("asset-gate", "gate", "asset", "done", { conditional: true, onReject: "artist" }),
        step("developer", "agent", "developer", "done", { attempts: 7, runner: "claude" }),
        step("spec-writer", "agent", "spec-writer", "waiting", { runner: "claude" }),
        step("skipped", "agent", "architect", "skipped", { runner: "claude" }),
        step("checks", "checks", null, "done", { onReject: "developer", attempts: 8, rejections: 5 }),
        step("review", "review", null, "done", { onReject: "developer", attempts: 9, rejections: 3 }),
        step("final", "gate", "final", "running", { onReject: "developer" }),
      ],
      attempts: [attempt("griller", "griller", "claude"), attempt("developer", "developer", "claude")],
      gates: [gate("final", "final")],
    });

  it("makes the Steps that wait for the human stand out, with the Runner of those an Agent works too", () => {
    const rail = railOf(feature()).filter((r) => !r.sub);
    expect(rail.map((r) => [r.key, r.human, r.runner])).toEqual([
      ["griller", true, "claude"],
      ["artist", false, "codex"],
      ["asset-gate", true, null],
      ["developer", false, "claude"],
      ["spec-writer", false, "claude"],
      ["skipped", false, "claude"],
      ["checks", false, null],
      ["review", false, null],
      ["final", true, null],
    ]);
  });

  it("says which Steps only run with Assets", () => {
    expect(railOf(feature()).filter((r) => r.conditional).map((r) => r.key)).toEqual(["artist", "asset-gate"]);
  });

  it("shows each loop with the times it sent the work back against its limit, a Gate's without one", () => {
    const loops = Object.fromEntries(railOf(feature()).filter((r) => r.loop).map((r) => [r.key, r.loop]));
    expect(loops).toEqual({
      "asset-gate": { to: "Artist", limit: null },
      checks: { to: "Developer", limit: { rejections: 5, max: 3, state: "near" } },
      review: { to: "Developer", limit: { rejections: 3, max: 3, state: "near" } },
      final: { to: "Developer", limit: null },
    });
  });

  it("says a loop is spent only when its Step escalated, near when the next rejection would escalate", () => {
    const limitOf = (over: Partial<Step>) => railOf(run({ steps: [step("dev", "agent", "developer", "done"), step("checks", "checks", null, "done", { onReject: "dev", ...over })] }))[1]!.loop!.limit;
    expect(limitOf({ rejections: 1 })!.state).toBe("ok");
    expect(limitOf({ rejections: 2 })!.state).toBe("near");
    expect(limitOf({ rejections: 3, status: "failed" })!.state).toBe("spent");
  });

  it("gives each Step its live state, the Runner of one that has not run yet from the Run's seats", () => {
    const rail = railOf(feature());
    const state = (key: string) => rail.find((r) => r.key === key)!.status.label;
    expect([state("final"), state("developer"), state("spec-writer"), state("skipped")]).toEqual(["Waiting for you", "Done", "Not started", "Skipped"]);
  });
});

describe("orchestratorDeciding", () => {
  it("is true when a running orchestrator attempt exists for the open gate's Step", () => {
    const r = run({ gates: [gate("final", "final")], attempts: [attempt("final", "orchestrator", "claude", "running")] });
    expect(orchestratorDeciding(r.gates[0]!, r)).toBe(true);
  });

  it("is false when no orchestrator attempt is running for the gate", () => {
    const r = run({ gates: [gate("final", "final")] });
    expect(orchestratorDeciding(r.gates[0]!, r)).toBe(false);
  });

  it("is false when the orchestrator attempt for the gate succeeded", () => {
    const r = run({ gates: [gate("final", "final")], attempts: [attempt("final", "orchestrator", "claude", "succeeded")] });
    expect(orchestratorDeciding(r.gates[0]!, r)).toBe(false);
  });

  it("is false when the gate has no stepId (old Run)", () => {
    const r = run({ gates: [gate(null, "final")], attempts: [attempt("dev", "orchestrator", "claude", "running")] });
    expect(orchestratorDeciding(r.gates[0]!, r)).toBe(false);
  });

  it("is false when the gate is already decided", () => {
    const decided = { ...gate("final", "final"), decidedAt: "2026-01-01T12:00:00Z", decision: "approve" as const };
    const r = run({ gates: [decided], attempts: [attempt("final", "orchestrator", "claude", "running")] });
    expect(orchestratorDeciding(r.gates[0]!, r)).toBe(false);
  });
});

describe("selection", () => {
  it("defaults to the Step with the open Gate, then the running Step, then the last finished one", () => {
    const withGate = run({ gates: [gate("final", "final")] });
    expect(defaultSelection(railOf(withGate), withGate)).toBe("final");
    const r = run();
    expect(defaultSelection(railOf(r), r)).toBe("review");
    const done = run({ steps: [step("a", "agent", "developer", "done"), step("b", "agent", "architect", "done"), step("c", "agent", "x", "waiting")] });
    expect(defaultSelection(railOf(done), done)).toBe("b");
  });

  it("keeps the Step the URL names when the rail has it, else falls back", () => {
    const r = run();
    expect(resolveSelection(railOf(r), "dev", r)).toBe("dev");
    expect(resolveSelection(railOf(r), "review/consolidator", r)).toBe("review/consolidator");
    expect(resolveSelection(railOf(r), "gone", r)).toBe("review");
    expect(resolveSelection(railOf(r), undefined, r)).toBe("review");
  });

  it("moves with the arrow keys and stops at the ends", () => {
    const rail = railOf(run());
    expect(neighbour(rail, "dev", 1)).toBe("review");
    expect(neighbour(rail, "dev", -1)).toBe("dev");
    expect(neighbour(rail, "final", 1)).toBe("final");
  });
});

describe("the effort in the Run detail", () => {
  const withEffort = (name: string, effort: string | null, stepId = "dev") => ({ ...attempt(stepId, name, "claude"), model: "opus", effort });

  it("follows the model on the rail, and says \"default effort\" when the seat left it to the Runner", () => {
    const high = railOf(run({ attempts: [withEffort("developer", "high")] }));
    const none = railOf(run({ attempts: [withEffort("developer", null)] }));

    expect(runnerLabel(high[0]!)).toBe("claude · opus · high");
    expect(runnerLabel(none[0]!)).toBe("claude · opus · default effort");
    expect(runnerLabel({ runner: "codex", model: null, effort: "low" })).toBe("codex · low");
  });

  it("shows the Runner alone with its default effort when no model is known, and nothing for a Step no Runner worked", () => {
    expect(runnerLabel({ runner: "claude", model: null, effort: null })).toBe("claude · default effort");
    expect(runnerLabel({ runner: null, model: null, effort: null })).toBe("");
  });

  it("shows on each Reviewer's sub-Step too", () => {
    const rail = railOf(run({ attempts: [withEffort("reviewer-a", "max", "review")] }));

    expect(rail.find((r) => r.key === "review/reviewer-a")?.effort).toBe("max");
  });

  it("groups Seats used by Runner, model and effort, and reads an attempt from before efforts as none", () => {
    const old = { ...attempt("dev", "developer", "claude"), model: "opus" } as any;
    delete old.effort;
    const v = stepViewOf(run({ attempts: [withEffort("developer", "high"), withEffort("developer", "high"), withEffort("developer", "low"), old] }), "dev")!;

    expect(v.seats.map((s) => [s.effort, s.attempts])).toEqual([["high", 2], ["low", 1], [null, 1]]);
  });
});

describe("stepViewOf", () => {
  it("collects a Step's attempts, seats used and Feedback", () => {
    const r = run({ iterations: [{ number: 1, feedback: "Fix R1" }, { number: 2, feedback: null }] as RunDetail["iterations"] });
    r.steps[0]!.iteration = 2;
    const v = stepViewOf(r, "dev")!;
    expect(v.attempts).toHaveLength(1);
    expect(v.seats).toEqual([{ agent: "Developer", runner: "claude", model: null, effort: null, attempts: 1 }]);
    expect(v.feedback.map((f) => f.feedback)).toEqual(["Fix R1"]);
  });

  it("shows only that Agent's attempts and Review for a sub-Step", () => {
    const r = run({ reviews: [review("reviewer-a", "x"), review("reviewer-b", "y")] });
    const v = stepViewOf(r, "review/reviewer-b")!;
    expect(v.attempts.map((a) => a.step)).toEqual(["reviewer-b"]);
    expect(v.tabs.flatMap((t) => t.rows.map((x) => x.review?.author))).toEqual(["reviewer-b"]);
    expect(v.remarks).toBeNull();
  });

  it("gives the running attempt and the open Gate of the Step", () => {
    const r = run({ gates: [gate("final", "final")], attempts: [attempt("dev", "developer", "claude", "running")] });
    expect(stepViewOf(r, "dev")!.running).not.toBeNull();
    expect(stepViewOf(r, "final")!.openGate?.kind).toBe("final");
  });

  it("knows nothing of a Step the Run does not have", () => {
    expect(stepViewOf(run(), "nope")).toBeNull();
  });
});

describe("remarks", () => {
  const consolidated = `Summary: ok.

Findings:
- player.gd:84 - The dash cooldown is not reset on respawn.
- dash.gd:12 - Gravity is off during the dash: make it an @export variable.

Dropped:
- Missing null check on AnimationPlayer: the node is required.

Doubts: None.

Recommendation: send back for the first one only.`;

  it("reads the bullets under a heading", () => {
    expect(itemsUnder(consolidated, "findings")).toEqual([
      { where: "player.gd:84", text: "The dash cooldown is not reset on respawn." },
      { where: "dash.gd:12", text: "Gravity is off during the dash: make it an @export variable." },
    ]);
    expect(itemsUnder("Findings:\n- None.\n\nVerdict", "findings")).toEqual([]);
    expect(itemsUnder("nothing", "findings")).toEqual([]);
  });

  it("numbers the remarks, matches each Reviewer's vote and marks a split as disputed", () => {
    const table = remarksOf([
      review("reviewer-a", "Findings:\n- player.gd:84 - cooldown\n- dash.gd:12 - gravity"),
      review("reviewer-b", "Findings:\n- player.gd:84 - cooldown not reset"),
      review("consolidator", consolidated, { final: true, verdict: "disagreement" }),
    ])!;
    expect(table.recommendation).toBe("send back for the first one only.");
    expect(table.remarks.map((r) => [r.id, r.dropped, r.disputed, r.votes.map((v) => `${v.reviewer}:${v.vote}`)])).toEqual([
      ["R1", false, false, ["A:change", "B:change"]],
      ["R2", false, true, ["A:change", "B:pass"]],
      ["R3", true, false, ["A:pass", "B:pass"]],
    ]);
  });

  it("has no votes for a solo Review, and nothing before the Review exists", () => {
    const table = remarksOf([review("reviewer-a", "Findings:\n- a.ts:1 - bug", { final: true })])!;
    expect(table.remarks[0]!.votes).toEqual([]);
    expect(table.remarks[0]!.disputed).toBe(false);
    expect(remarksOf([])).toBeNull();
    expect(remarksOf([review("reviewer-a", "x")])).toBeNull();
  });

  it("reads only the latest attempt's Reviews", () => {
    const table = remarksOf([
      review("reviewer-a", "Findings:\n- old.ts:1 - old", { final: true, attempt: 1 }),
      review("reviewer-a", "Findings:\n- new.ts:2 - new", { final: true, attempt: 2 }),
    ])!;
    expect(table.remarks.map((r) => r.where)).toEqual(["new.ts:2"]);
  });
});

describe("attempt tabs", () => {
  let ids = 0;
  const at = (hhmm: string) => `2026-12-01T${hhmm}:00.000Z`;
  /** An attempt of `stepId` by `name`, numbered `n` in Iteration `it`, from `start` to `end` (HH:MM). */
  const row = (stepId: string, name: string, it: number, n: number, start: string, end: string | null, extra: Partial<RunDetail["attempts"][number]> = {}) =>
    ({ ...attempt(stepId, name, "claude"), id: ++ids, iteration: it, attempt: n, startedAt: at(start), endedAt: end && at(end), ...extra }) as RunDetail["attempts"][number];
  const decided = (stepId: string, kind: RunDetail["gates"][number]["kind"], opened: string, decision: RunDetail["gates"][number]["decision"], extra: Partial<RunDetail["gates"][number]> = {}) =>
    ({ ...gate(stepId, kind), id: ++ids, openedAt: at(opened), decidedAt: at(opened), decision, ...extra }) as RunDetail["gates"][number];
  const check = (n: number, exitStatus: number, ran: string) => ({ id: ++ids, iteration: 1, attempt: n, command: "test", exitStatus, output: "out", ranAt: at(ran) });
  const tabsOf = (r: RunDetail, key: string) => stepViewOf(r, key)!.tabs;

  const architect = () => step("architect", "agent", "architect", "done");
  const developer = () => step("dev", "agent", "developer", "done");

  it("gives one tab per attempt, the latest first, labelled with its Iteration and attempt", () => {
    const r = run({ steps: [developer()], attempts: [row("dev", "developer", 1, 1, "10:00", "10:10"), row("dev", "developer", 2, 1, "11:00", "11:10"), row("dev", "developer", 2, 2, "12:00", null, { status: "running" })] });
    expect(tabsOf(r, "dev").map((t) => [t.label, t.status])).toEqual([
      ["Iteration 2 · attempt 2", "running"],
      ["Iteration 2 · attempt 1", "succeeded"],
      ["Iteration 1 · attempt 1", "succeeded"],
    ]);
  });

  it("keeps apart attempts that share a number outside a Review, as Runs from before refused attempts were numbered do", () => {
    const r = run({ steps: [architect()], attempts: [row("architect", "architect", 1, 1, "10:00", "10:10"), row("architect", "architect", 1, 1, "10:20", "10:30")] });
    expect(tabsOf(r, "architect").map((t) => t.rows.length)).toEqual([1, 1]);
  });

  it("groups one round of a duo Review in one tab, each Reviewer with its Review, a re-asked verdict in its round", () => {
    const r = run({
      steps: [step("review", "review", null, "done")],
      attempts: [
        row("review", "reviewer-a", 1, 1, "10:00", "10:05"),
        row("review", "reviewer-b", 1, 1, "10:00", "10:04"),
        row("review", "consolidator", 1, 1, "10:05", "10:06", { status: "refused", error: "No verdict." }),
        row("review", "consolidator", 1, 1, "10:06", "10:08"),
        row("review", "reviewer-a", 1, 2, "11:00", "11:05"),
      ],
      reviews: [
        review("reviewer-a", "A1", { verdict: "changes requested" }),
        review("reviewer-b", "B1", { verdict: "pass" }),
        review("consolidator", "C1", { final: true }),
        review("reviewer-a", "A2", { attempt: 2, verdict: "pass" }),
      ],
    });
    const [second, first] = tabsOf(r, "review");
    expect(first!.label).toBe("Iteration 1 · attempt 1");
    expect(first!.status).toBe("succeeded");
    expect(first!.rows.map((x) => [x.attempt.step, x.attempt.status, x.review?.body ?? null])).toEqual([
      ["reviewer-a", "succeeded", "A1"],
      ["reviewer-b", "succeeded", "B1"],
      ["consolidator", "refused", null],
      ["consolidator", "succeeded", "C1"],
    ]);
    expect(second!.rows.map((x) => x.review?.body)).toEqual(["A2"]);
    // A round is told by its final verdict, not by its Agents having run; one without a final Review yet by its attempts.
    expect(tabStatus(first!).label).toBe("Changes requested");
    expect(tabStatus(second!).label).toBe("Succeeded");
    expect(tabsOf(r, "review/reviewer-b").map((t) => t.rows.map((x) => x.attempt.step))).toEqual([["reviewer-b"]]);
  });

  it("leaves a Conversation to its thread: each answer and turn shows once, in the chat, not again in the Output", () => {
    // Run #23's grilling: a round of questions, the human's answers, then a proposed summary.
    const griller = step("griller", "conversation", "griller", "done");
    const questions = decided("griller", "conversation", "10:05", "answer", { evidence: "1. Spawn warning?", feedback: "Q1 : yes" });
    const summary = decided("griller", "conversation", "10:20", "confirm", { evidence: "# Build summary" });
    const escalation = decided("griller", "escalation", "10:40", "retry");
    const turn = (author: "agent" | "human", kind: RunDetail["conversation"][number]["kind"], created: string) => ({ id: ++ids, stepId: "griller", author, kind, body: "…", answeredBy: null, createdAt: at(created) });
    const r = run({
      steps: [griller],
      gates: [questions, summary, escalation],
      conversation: [turn("agent", "questions", "10:05"), turn("human", "answer", "10:06"), turn("agent", "summary", "10:20"), turn("human", "confirm", "10:21")],
      attempts: [
        row("griller", "griller", 1, 1, "10:00", "10:05", { summary: "This round is the four open questions." }),
        row("griller", "griller", 1, 2, "10:10", "10:20", { summary: "The four answers: 1. no warning." }),
        row("griller", "griller", 1, 3, "10:25", "10:30", { status: "refused", summary: "I could not read the spec." }),
        row("griller", "griller", 1, 4, "10:35", "10:40", { summary: "I changed the spec too." }),
      ],
    });
    const view = stepViewOf(r, "griller")!;
    const [noTurn, refused, second, first] = view.tabs;
    // The chat holds the turns and the answers: the Conversation Gates are no follow-up, nor a Gate record of their own.
    expect(first!.followUps).toEqual([]);
    expect(second!.followUps).toEqual([]);
    expect(view.gates).toEqual([]);
    // What an attempt said about the turn it wrote repeats that turn; one that wrote no turn keeps its words.
    expect([first, second].map((t) => t!.rows[0]!.said)).toEqual([null, null]);
    expect(refused!.rows[0]!.said).toBe("I could not read the spec.");
    expect(noTurn!.rows[0]!.said).toBe("I changed the spec too.");
    expect(noTurn!.followUps).toEqual([{ kind: "gate", gate: escalation }]);
  });

  it("keeps what any other Step's attempt said", () => {
    const r = run({ steps: [architect()], attempts: [row("architect", "architect", 1, 1, "10:00", "10:10", { summary: "Wrote ADR 0007." })] });
    expect(tabsOf(r, "architect")[0]!.rows[0]!.said).toBe("Wrote ADR 0007.");
  });

  it("puts the Step's Escalation, with the human's Feedback, after the attempt it followed, and out of the Gate list", () => {
    const escalation = decided("architect", "escalation", "10:10", "retry", { feedback: "Write no ADR." });
    const r = run({ steps: [architect()], gates: [escalation], attempts: [row("architect", "architect", 1, 1, "10:00", "10:10", { status: "refused" }), row("architect", "architect", 1, 2, "10:15", "10:30")] });
    const [latest, refused] = tabsOf(r, "architect");
    expect(refused!.followUps).toEqual([{ kind: "gate", gate: escalation }]);
    expect(latest!.followUps).toEqual([]);
    expect(stepViewOf(r, "architect")!.gates).toEqual([]);
  });

  it("says why the Developer went again: the failed Check, the Review that asked for changes, the Feedback at the Gate", () => {
    const failed = check(1, 1, "10:31");
    const escalated = decided("checks", "escalation", "10:32", "retry");
    const changes = review("consolidator", "Fix it", { final: true, createdAt: at("10:50") });
    const sentBack = decided("review", "escalation", "10:51", "retry", { feedback: "Fix the three findings." });
    const r = run({
      steps: [developer(), step("checks", "checks", null, "done"), step("review", "review", null, "done")],
      attempts: [row("dev", "developer", 1, 1, "10:00", "10:30"), row("dev", "developer", 1, 2, "11:00", "11:20")],
      checks: [failed, check(1, 0, "10:40")],
      reviews: [review("reviewer-a", "only an opinion", { createdAt: at("10:45") }), changes, review("consolidator", "Still wrong", { final: true, attempt: 2, createdAt: at("11:30") })],
      gates: [escalated, sentBack],
    } as Partial<RunDetail>);
    const [latest, first] = tabsOf(r, "dev");
    expect(first!.followUps).toEqual([
      { kind: "check", check: failed },
      { kind: "gate", gate: escalated },
      { kind: "review", review: changes },
      { kind: "gate", gate: sentBack },
    ]);
    // Nothing has sent the latest attempt back yet.
    expect(latest!.followUps).toEqual([]);
  });

  it("names the Asset an Artist attempt drew, and shows its rejection after it", () => {
    const judged = decided("asset-gate", "asset", "10:20", "reject", {
      verdicts: [
        { assetId: 1, verdict: "approve", feedback: null },
        { assetId: 2, verdict: "reject", feedback: "Only 3 fireballs." },
      ],
    });
    const r = run({
      steps: [step("artist", "artist", null, "done"), step("asset-gate", "gate", "asset", "done")],
      assets: [{ id: 1, name: "Bar" }, { id: 2, name: "Icon" }],
      gates: [judged],
      attempts: [row("artist", "artist", 1, 1, "10:00", "10:05", { assetId: 1 }), row("artist", "artist", 1, 1, "10:05", "10:10", { assetId: 2 }), row("artist", "artist", 2, 1, "10:30", "10:35", { assetId: 2 })],
    } as unknown as Partial<RunDetail>);
    const tabs = tabsOf(r, "artist");
    expect(tabs.map((t) => t.label)).toEqual(["Iteration 2 · attempt 1 · Icon", "Iteration 1 · attempt 1 · Icon", "Iteration 1 · attempt 1 · Bar"]);
    expect(tabs[1]!.followUps).toEqual([{ kind: "verdict", gate: judged, verdict: judged.verdicts[1] }]);
    expect(tabs[2]!.followUps).toEqual([]);
  });

  it("finds the Artist's attempts, which are recorded without their Step", () => {
    const r = run({ steps: [step("artist", "artist", null, "done")], attempts: [row("artist", "artist", 1, 1, "10:00", "10:05", { stepId: null })] });
    expect(tabsOf(r, "artist")).toHaveLength(1);
  });

  it("leaves out the Orchestrator's calls, which decide for the Step but are not its attempts", () => {
    const r = run({ steps: [developer()], attempts: [row("dev", "developer", 1, 1, "10:00", "10:10"), row("dev", "orchestrator", 1, 7, "10:10", "10:11")] });
    expect(tabsOf(r, "dev").map((t) => t.rows.map((x) => x.attempt.step))).toEqual([["developer"]]);
  });
});
