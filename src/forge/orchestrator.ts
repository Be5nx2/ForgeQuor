import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { describeDuration } from "../duration.js";
import type { StepResult } from "../runner/runner.js";
import { delegates } from "./autopilot.js";
import { GateError } from "./errors.js";
import { SANDBOXED_TESTS_RULE } from "./review.js";
import { readReviewBrief, snapshotWorktree, changesBetween, changedFilesInRun } from "./workspace.js";
import { sweepForbiddenChanges } from "./deliverables.js";
import { createRunRecords, usedRecorder } from "./run-records.js";
import { createConversationRecords } from "./conversation-records.js";
import { GRILLING_TRANSCRIPT } from "./feature.js";
import type { AgentSeat } from "./workflow.js";
import type { GateMaterial } from "./gates.js";
import type { AutopilotSettings, Gate, GateAction, HandBackReason, RunUpdate, Verdict } from "./types.js";

/** The name of the Orchestrator's attempts in a Run's record. */
export const ORCHESTRATOR_STEP = "orchestrator";

/** What the Orchestrator decided: the Gate's own choices, or giving the Gate back. */
export type Decision =
  | { action: "approve" | "reject"; feedback?: string; reasoning: string }
  | { action: "judge"; verdicts: Verdict[]; reasoning: string }
  | { action: "answer"; message: string; reasoning: string }
  | { action: "confirm"; reasoning: string }
  | { action: "retry"; feedback?: string; reasoning: string }
  | { action: "go_back"; target: string; feedback: string; reasoning: string }
  | { action: "hand_back"; reason: Extract<HandBackReason, "no_recommendation" | "abandon_suggested">; recommendation: string };

/**
 * The Gate actions the Orchestrator can take at a Gate it is offered: abandoning is never one of them. An Escalation
 * offers retrying the Step that failed, and going back when an earlier Step is done.
 */
export function delegableActions(gate: Pick<Gate, "actions" | "redo">): GateAction[] {
  const own = gate.actions.filter((a) => a === "approve" || a === "reject" || a === "judge" || a === "answer" || a === "confirm");
  if (!gate.redo) return own;
  return [...own, "retry", ...(gate.redo.goBack.length ? (["go_back"] as const) : [])];
}

/** Whether a decision sends work back (a rejection, or an Escalation's retry or go-back): what the rejection cap counts. */
const redirects = (d: Decision): d is Extract<Decision, { action: "reject" | "retry" | "go_back" }> => d.action === "reject" || d.action === "retry" || d.action === "go_back";

/** Whether an Asset Gate decision rejects at least one Asset: that is one delegated rejection. */
const rejectsAssets = (d: Decision): d is Extract<Decision, { action: "judge" }> => d.action === "judge" && d.verdicts.some((v) => v.action === "reject");

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** The verdicts of an Asset Gate: one per pending Asset, none twice, a Feedback for each rejection. */
function parseVerdicts(given: unknown, assetIds: readonly number[]): Verdict[] | { problem: string } {
  if (!Array.isArray(given)) return { problem: `A judge needs "verdicts": a list with one verdict for each pending Asset (${assetIds.join(", ")}).` };
  const seen = new Set<number>();
  const verdicts: Verdict[] = [];
  for (const v of given) {
    const id = (v as { assetId?: unknown } | null)?.assetId;
    if (typeof id !== "number" || !assetIds.includes(id)) return { problem: `Asset ${String(id)} is not pending at this Gate: the pending Assets are ${assetIds.join(", ")}.` };
    if (seen.has(id)) return { problem: `Asset ${id} has more than one verdict: give each Asset's verdict once.` };
    seen.add(id);
    const { action, feedback } = v as { action?: unknown; feedback?: unknown };
    if (action !== "approve" && action !== "reject") return { problem: `The verdict of Asset ${id} must be "approve" or "reject".` };
    if (action === "approve") verdicts.push({ assetId: id, action });
    else {
      const why = text(feedback);
      if (!why) return { problem: `Rejecting Asset ${id} needs a "feedback" saying what to change.` };
      verdicts.push({ assetId: id, action, feedback: why });
    }
  }
  const missing = assetIds.filter((id) => !seen.has(id));
  if (missing.length) return { problem: `Give a verdict for every pending Asset, all at once: Asset ${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} none.` };
  return verdicts;
}

/** Reads the Orchestrator's answer: one JSON object, alone or in a code fence. Returns the decision, or what is wrong with the answer. */
export function parseDecision(answer: string, offered: readonly GateAction[], goBackTo: readonly string[] = [], assetIds: readonly number[] = []): Decision | { problem: string } {
  const body = answer.trim().replace(/^```(?:json)?\s*\n/i, "").replace(/\n```\s*$/, "").trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { problem: "The answer is not a JSON object. Answer with the JSON object alone." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { problem: "The answer is not a JSON object. Answer with the JSON object alone." };
  const given = parsed as Record<string, unknown>;
  const choices = [...offered, "hand_back"].join(", ");
  if (given.action === "abandon") return { problem: `Abandoning is not yours to decide, and is not offered. "action" is one of: ${choices}.` };
  if (given.action === "hand_back") {
    const reason = given.reason;
    if (reason !== "no_recommendation" && reason !== "abandon_suggested") return { problem: `A hand_back needs "reason": "no_recommendation" or "abandon_suggested".` };
    const recommendation = text(given.recommendation);
    if (!recommendation) return { problem: `A hand_back needs a "recommendation": what you would do and why, for the human.` };
    return { action: "hand_back", reason, recommendation };
  }
  const acts = ["approve", "reject", "judge", "retry", "go_back", "answer", "confirm"] as const;
  if (!acts.includes(given.action as never)) return { problem: `"action" is one of: ${choices}.` };
  const action = given.action as (typeof acts)[number];
  if (!offered.includes(action)) return { problem: `This Gate does not offer "${action}". "action" is one of: ${choices}.` };
  const reasoning = text(given.reasoning);
  if (!reasoning) return { problem: `"reasoning" is required: say why, in a few sentences.` };
  if (action === "judge") {
    const verdicts = parseVerdicts(given.verdicts, assetIds);
    return "problem" in verdicts ? verdicts : { action: "judge", verdicts, reasoning };
  }
  if (action === "retry") return { action: "retry", feedback: text(given.feedback) ?? undefined, reasoning };
  if (action === "go_back") {
    const target = text(given.target);
    if (!target || !goBackTo.includes(target)) return { problem: `A go_back needs a "target": the Step to go back to, one of: ${goBackTo.join(", ")}.` };
    const why = text(given.feedback);
    if (!why) return { problem: `A go_back needs a "feedback" saying what to change.` };
    return { action: "go_back", target, feedback: why, reasoning };
  }
  if (action === "approve") return { action: "approve", reasoning };
  if (action === "confirm") return { action: "confirm", reasoning };
  if (action === "answer") {
    const message = text(given.message);
    if (!message) return { problem: `An answer needs a "message": what you tell the Griller, as the human would, answering each question by its number.` };
    return { action: "answer", message, reasoning };
  }
  const feedback = text(given.feedback);
  if (!feedback) return { problem: `A reject needs a "feedback" saying what to change.` };
  return { action: "reject", feedback, reasoning };
}

const INSTRUCTIONS = `You are the Orchestrator of a Forgequor Run on Autopilot: the human delegated to you the decisions they would take at the Run's Gates.

You decide as the human would, on the evidence, holding the work to their Directives. You read what the other Agents produced (the Run Notes, the Review Brief, the Reviews, the Checks, the code and its diff) and you do not decide on a summary alone.

You are read-only: you change nothing in the worktree. You never abandon a Run and never merge a pull request; those stay the human's. When you have no logical recommendation, or you think the Run should not go on, give the Gate back to the human with what you recommend.

You answer with ONE JSON object and nothing else.`;

/** What the Orchestrator is told it answers with, for the Gate's choices. */
function answerFormat(offered: readonly GateAction[], kind: string): string {
  const lines: string[] = [];
  if (offered.includes("answer")) lines.push(`{"action": "answer", "message": "your answer to the round, as the human would write it, by question number", "reasoning": "why"}`);
  if (offered.includes("confirm")) lines.push(`{"action": "confirm", "reasoning": "why the summary is right"}`);
  if (offered.includes("approve")) lines.push(`{"action": "approve", "reasoning": "why, in a few sentences"}`);
  if (offered.includes("judge")) lines.push(`{"action": "judge", "verdicts": [{"assetId": 12, "action": "approve"}, {"assetId": 13, "action": "reject", "feedback": "what the Artist must change, concretely"}], "reasoning": "why"}  (one verdict for EVERY pending Asset, all at once; a rejection always carries its own Feedback)`);
  if (offered.includes("retry")) lines.push(`{"action": "retry", "feedback": "optional: what to do differently this time", "reasoning": "why"}`);
  if (offered.includes("go_back")) lines.push(`{"action": "go_back", "target": "the id of an earlier done Step", "feedback": "what to change", "reasoning": "why"}`);
  if (offered.includes("reject")) lines.push(`{"action": "reject", "feedback": "what the ${kind === "spec" ? "Spec Writer" : "Developer"} must change", "reasoning": "why"}`);
  lines.push(`{"action": "hand_back", "reason": "no_recommendation" | "abandon_suggested", "recommendation": "what you would do, and why"}`);
  return lines.join("\n");
}

/** Where a delegated conversation stands against its cap of rounds. */
interface ConversationState {
  answered: number;
  cap: number;
  /** The next answer is the last: the Griller is told to conclude. */
  concluding: boolean;
}

/** What the Griller is told once the cap of delegated rounds is reached. */
const CONCLUDE = "That is as many rounds as we will have. Stop asking: conclude with your best summary now, propose it, and make your own choice where something is still open.";

/** One earlier decision of the Orchestrator, as a new session is told about it. */
interface Earlier {
  kind: string;
  step: string | null;
  decision: string;
  feedback: string | null;
  reasoning: string | null;
}

/** How much of an earlier reasoning a briefing carries, so that it stays small on a long Run. */
const REASONING_CUT = 500;

const cutReasoning = (s: string) => (s.length > REASONING_CUT ? `${s.slice(0, REASONING_CUT).trimEnd()}…` : s);

const bullet = (e: Earlier, i: number) => `${i + 1}. ${e.kind} Gate${e.step ? ` of Step "${e.step}"` : ""}: ${e.decision}${e.feedback ? ` with Feedback: ${e.feedback}` : ""}${e.reasoning ? ` (your reasoning: ${cutReasoning(e.reasoning)})` : ""}`;

/** What `createOrchestrator` needs of the Forge core. */
export interface OrchestratorDeps {
  pool: pg.Pool;
  /** The Runner the Run's Orchestrator seat works through, or why it has none. */
  seatOf(runId: number): Promise<{ seat: AgentSeat | null; problem?: string }>;
  /** What the Gate offers: its kind's actions for this Gate and, for an Escalation, the Steps it can go back to. */
  offersOf(gateId: number): Promise<Pick<Gate, "actions" | "redo">>;
  /** Carries out a decision exactly as a human's, through the Gate. Throws a GateError when the Gate is already decided. */
  decide(input: { gateId: number; action: GateAction; feedback?: string; target?: string; message?: string; verdicts?: Verdict[] }, by: { by: "orchestrator"; reasoning: string }): Promise<unknown>;
  /** Tells the human a Gate is theirs after all. */
  handedBack(runId: number, gate: Gate, reason: HandBackReason): Promise<void>;
  /** What the Gate's kind makes the Orchestrator read besides the Gate itself (the Assets and their images), or null. */
  materialOf(gateId: number): Promise<GateMaterial | null>;
  /** Pauses the Run, waiting at this Gate, until its Quota is back (`resetsAt`, when the Runner said): the decision is asked again then. */
  pause(runId: number, resetsAt: Date | null): Promise<void>;
  changed(runId: number): void;
  emit(update: RunUpdate): void;
  stepTimeoutMs: number;
}

export interface Orchestrator {
  /** Decides the open Gate `gateId` of a Run on Autopilot, or gives it back. Never rejects. Does nothing for a Gate it does not answer or that is already settled. */
  delegate(gateId: number): Promise<void>;
  /** Stops what the Orchestrator is doing for this Gate (the human decided it meanwhile, or abandoned the Run). */
  cancel(gateId: number): void;
  cancelRun(runId: number): void;
}

function thinkingKind(raw: string): "thinking" | undefined {
  try {
    const msg = JSON.parse(raw);
    return msg?.type === "system" && msg?.subtype === "thinking_tokens" ? "thinking" : undefined;
  } catch {
    return undefined;
  }
}

export function createOrchestrator(deps: OrchestratorDeps): Orchestrator {
  const { pool } = deps;
  const working = new Map<number, { runId: number; abort: AbortController }>();

  async function load(gateId: number) {
    const { rows } = await pool.query(
      `SELECT g.id AS gate_id, g.run_id, g.iteration, g.step, g.kind, g.reason, g.evidence, g.decided_at, g.handed_back_reason,
              r.state, r.autopilot, r.worktree_path, r.title, r.task, r.base_branch, p.default_branch
       FROM gates g JOIN runs r ON r.id = g.run_id JOIN projects p ON p.id = r.project_id WHERE g.id = $1`,
      [gateId],
    );
    return rows[0] as Record<string, any> | undefined;
  }

  async function earlierDecisions(runId: number): Promise<Earlier[]> {
    const { rows } = await pool.query(
      "SELECT kind, step, decision, feedback, reasoning FROM gates WHERE run_id = $1 AND decided_by = 'orchestrator' AND decided_at IS NOT NULL ORDER BY id",
      [runId],
    );
    return rows;
  }

  /** The delegated rejections, retries and go-backs of a Run at one Workflow Step: an Escalation counts against the Step that failed. */
  async function redirectionsAt(runId: number, step: string | null): Promise<Earlier[]> {
    return (await earlierDecisions(runId)).filter((e) => (e.decision === "reject" || e.decision === "retry" || e.decision === "go_back") && e.step === step);
  }

  /** How many rounds of a conversation Step the Orchestrator answered so far in this Run. */
  async function delegatedTurns(runId: number, step: string | null): Promise<number> {
    return (await earlierDecisions(runId)).filter((e) => e.decision === "answer" && e.step === step).length;
  }

  /** What the Orchestrator reads at a Gate of this kind besides the Gate's own evidence. */
  async function material(row: Record<string, any>, turns: ConversationState | null): Promise<Array<string | null>> {
    const runId = Number(row.run_id);
    if (row.kind === "conversation") {
      const said = row.worktree_path && existsSync(join(row.worktree_path, GRILLING_TRANSCRIPT)) ? readFileSync(join(row.worktree_path, GRILLING_TRANSCRIPT), "utf8").trim() : null;
      return [
        said ? `The conversation so far (also in \`${GRILLING_TRANSCRIPT}\`):\n${said.slice(-20000)}` : "The conversation has only begun.",
        `You answer for the human: for each question, take the Griller's recommended answer when it is logical, and the Directives when they speak to it. Give the Gate back (no_recommendation) ONLY for a question that is complex and has no logical recommendation, never to be safe. When the Griller proposes a summary and no open question remains, confirm it.`,
        turns ? `Rounds you already answered: ${turns.answered} of ${turns.cap} allowed.${turns.concluding ? " This is the last one: Forgequor adds to your message that the Griller must conclude with its best summary. After it, you confirm that summary or give the Gate back." : ""}` : null,
      ];
    }
    if (row.kind === "spec") {
      const confirmed = await createConversationRecords(pool, runId).confirmedSummary();
      return [
        confirmed ? `The summary of the grilling the human (or you) confirmed, which the spec must carry out:\n${confirmed}` : null,
        `Approve the spec when it carries out the confirmed summary, holds the Directives and is complete enough for the Architect and the Developer to build from. Otherwise reject it with the Feedback the Spec Writer needs to redo it.`,
      ];
    }
    const { rows: checks } = await pool.query("SELECT command, exit_status, output FROM check_results WHERE run_id = $1 AND iteration = $2 ORDER BY id", [runId, row.iteration]);
    const review = await createRunRecords(pool, runId, row.iteration).finalReview();
    const brief = row.worktree_path ? readReviewBrief(row.worktree_path) : null;
    return [
      brief ? `Review Brief the Developer wrote:\n${brief.trim()}` : "The Developer wrote no Review Brief.",
      checks.length
        ? `Checks of this Iteration:\n${checks.map((c) => `- ${c.command}: ${c.exit_status === 0 ? "passed" : `FAILED (exit ${c.exit_status ?? "killed"})\n${String(c.output).slice(-1500)}`}`).join("\n")}`
        : "The Project has no Checks.",
      review ? `The Review the Run acted on (${review.verdict}):\n${review.body}` : "The Run was not reviewed.",
    ];
  }

  /** The Gate's evidence and the Run's material, as the Orchestrator reads them. */
  async function briefing(row: Record<string, any>, offered: readonly GateAction[], rejections: number, goBack: readonly string[], turns: ConversationState | null, gateMaterial: GateMaterial | null): Promise<string> {
    const autopilot = row.autopilot as AutopilotSettings;
    // Each Gate starts a fresh session: what the Orchestrator decided before travels here, not in a resumed history (osg-01).
    const earlier = await earlierDecisions(Number(row.run_id));
    // Scope check: instructed, not enforced — the Gate does not parse the reasoning.
    // The list exists only to serve scope checking; it is absent when Directives are empty.
    const touchedFilesBlock =
      (row.kind === "final" || row.kind === "review") && autopilot.directives && row.worktree_path
        ? await (async () => {
            const files = await changedFilesInRun(row.worktree_path, row.base_branch ?? row.default_branch);
            const list = files.length ? files.map((f: string) => `- ${f}`).join("\n") : "(none)";
            return (
              `Files this change touches:\n${list}\n\n` +
              `Before deciding, compare each file above against every scope constraint in the Directives. ` +
              `When a file or the nature of the change falls outside a scope constraint: reject and name the file ` +
              `and the Directive it breaks in your Feedback — unless the Review Brief above convincingly justifies ` +
              `the deviation, in which case give the Gate back (hand_back, no_recommendation) with that justification ` +
              `as your recommendation. Never approve silently past a Directive. ` +
              `Your reasoning must name each Directive you checked.`
            );
          })()
        : null;
    // Whatever the Directives say: a test that leaves its sandbox is never approved (ap-09).
    const sandboxBlock =
      row.kind === "final"
        ? `Tests: ${SANDBOXED_TESTS_RULE} Look for such a test in the Reviews, the Review Brief and the tests the diff adds or changes. ` +
          `When the evidence shows one, reject, naming the test (file and test name) in your Feedback. ` +
          `When you suspect one but cannot tell, give the Gate back (hand_back, no_recommendation) saying which test and why.`
        : null;
    const parts: Array<string | null> = [
      `Directives from the human:\n${autopilot.directives || "(none)"}`,
      touchedFilesBlock,
      sandboxBlock,
      `The Run: "${row.title}"\n\nTask:\n${row.task}`,
      `Earlier decisions in this Run:\n${earlier.length ? earlier.map(bullet).join("\n") : "(none yet)"}`,
      `A ${row.kind} Gate is open. ${row.reason}${row.evidence ? `\n\nEvidence:\n${row.evidence}` : ""}`,
      ...(await material(row, turns)),
      gateMaterial?.text ?? null,
      row.kind === "review"
        ? "The Reviewers disagree and the Consolidator could not settle it: choose a side, with your reasoning. Approving goes on as if the Review passed; rejecting sends the Developer back with your Feedback."
        : null,
      `Where the Run's material lives: your working directory is the Run's worktree, on the Run's branch. The change is \`git diff origin/${row.base_branch ?? row.default_branch}...HEAD\`. The Agents' notes (spec, transcripts, Reviews) are in \`.forgequor/\`. You may read anything; you may change nothing outside \`.forgequor/\`.`,
      row.kind === "conversation" ? null : `${row.kind === "escalation" ? "Retries and go-backs" : "Rejections"} you already made at this Step: ${rejections} of ${autopilot.maxRejections} allowed; one more past that cap goes to the human.`,
      goBack.length ? `The done Steps you can go back to: ${goBack.join(", ")}.` : null,
      `Your choices:\n${answerFormat(offered, row.kind)}`,
    ];
    return parts.filter(Boolean).join("\n\n");
  }

  async function startAttempt(row: Record<string, any>, seat: AgentSeat) {
    const records = createRunRecords(pool, Number(row.run_id), row.iteration);
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM step_attempts WHERE run_id = $1 AND step = $2", [row.run_id, ORCHESTRATOR_STEP]);
    const attemptId = await records.startAttempt({ step: ORCHESTRATOR_STEP, attempt: rows[0].n + 1, runner: seat.runnerName, model: seat.model, effort: seat.effort, stepId: row.step ?? undefined });
    return { records, attemptId };
  }

  /** One call to the Orchestrator's Runner, recorded as an attempt. Aborted when the human decides first or the Run is abandoned. */
  async function call(row: Record<string, any>, seat: AgentSeat, prompt: string, session: { start: true } | { resume: string }, signal: AbortSignal, images: string[]): Promise<StepResult> {
    const { records, attemptId } = await startAttempt(row, seat);
    const log: string[] = [];
    const abort = new AbortController();
    const stop = () => abort.abort();
    if (signal.aborted) abort.abort();
    signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, deps.stepTimeoutMs);
    let timedOut = false;
    deps.changed(Number(row.run_id));
    let result: StepResult;
    const used = usedRecorder(records, attemptId, () => deps.changed(Number(row.run_id)));
    try {
      result = await seat.runner.run(
        { instructions: INSTRUCTIONS, prompt, cwd: row.worktree_path, model: seat.model, effort: seat.effort, readonly: true, session, signal: abort.signal, ...(images.length ? { images } : {}) },
        (e) => {
          if (e.raw) log.push(e.raw);
          used.hear(e);
          const kind = thinkingKind(e.raw) ?? e.kind;
          deps.emit({ type: "progress", runId: Number(row.run_id), attemptId, kind, summary: e.summary });
        },
      );
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
    if (timedOut && result.status === "failed") result = { status: "failed", error: `The Orchestrator timed out after ${describeDuration(deps.stepTimeoutMs)} and was killed.` };
    await used.settled();
    await records.finishAttempt(attemptId, result, log.join("\n"));
    deps.changed(Number(row.run_id));
    return result;
  }

  /**
   * Asks for a decision: in a fresh session at a Gate's first try, or resuming `session`, the one that Gate's first try
   * returned, for its retry. A resume that finds its session lost starts fresh with the same prompt, which is self-contained.
   */
  async function ask(row: Record<string, any>, seat: AgentSeat, prompt: string, session: string | null, signal: AbortSignal, images: string[]): Promise<StepResult> {
    const result = await call(row, seat, prompt, session ? { resume: session } : { start: true }, signal, images);
    if (result.status === "failed" && result.sessionLost && session) return call(row, seat, prompt, { start: true }, signal, images);
    return result;
  }

  async function handBack(row: Record<string, any>, reason: HandBackReason, recommendation: string | null) {
    const { rows } = await pool.query(
      `UPDATE gates SET handed_back_reason = $2, handed_back_recommendation = $3
       WHERE id = $1 AND decided_at IS NULL AND EXISTS (SELECT 1 FROM runs WHERE runs.id = gates.run_id AND runs.autopilot IS NOT NULL) RETURNING id`,
      [row.gate_id, reason, recommendation],
    );
    if (!rows[0]) return;
    deps.changed(Number(row.run_id));
    await deps.handedBack(Number(row.run_id), { id: Number(row.gate_id), kind: row.kind } as Gate, reason);
  }

  async function run(gateId: number): Promise<void> {
    const row = await load(gateId);
    if (!row || row.decided_at || row.handed_back_reason || row.state !== "waiting") return;
    const autopilot = row.autopilot as AutopilotSettings | null;
    if (!delegates(autopilot, row.kind)) return;
    const runId = Number(row.run_id);
    const control = new AbortController();
    working.set(gateId, { runId, abort: control });
    try {
      const { seat, problem } = await deps.seatOf(runId);
      if (!seat) return await handBack(row, "failed", `The Orchestrator has no usable Runner: ${problem ?? "its seat has none"}.`);
      // The actions the Gate offers to anyone, never abandon.
      const offers = await deps.offersOf(gateId);
      let offered = delegableActions(offers);
      // A conversation is capped in rounds: past the cap the Griller concludes, and the Orchestrator confirms its summary or gives it back.
      let turns: ConversationState | null = null;
      if (row.kind === "conversation") {
        const answered = await delegatedTurns(runId, row.step);
        const cap = autopilot!.maxTurns;
        const summary = offered.includes("confirm");
        if (answered >= cap && summary) offered = offered.filter((a) => a !== "answer");
        else if (answered > cap) return await handBack(row, "cap_reached", `The Griller kept asking after ${answered} delegated answers, the last telling it to conclude with its best summary.`);
        turns = { answered, cap, concluding: answered >= cap && !summary };
      }
      const goBackTo = offers.redo?.goBack.map((s) => s.stepId) ?? [];
      const earlierRedirections = await redirectionsAt(runId, row.step);
      const gateMaterial = await deps.materialOf(gateId);
      const assetIds = gateMaterial?.assetIds ?? [];
      const briefed = await briefing(row, offered, earlierRedirections.length, goBackTo, turns, gateMaterial);
      let prompt = briefed;
      const before = await snapshotWorktree(row.worktree_path);
      let decision: Decision | undefined;
      let lastProblem = "";
      // This Gate's own session, for the retry after an invalid answer: kept in memory, never stored.
      let session: string | null = null;
      for (let tries = 0; tries < 2 && !decision; tries++) {
        const result = await ask(row, seat, prompt, session, control.signal, gateMaterial?.images ?? []);
        if (control.signal.aborted) return;
        // Not the Gate's fault, nor a reason to bother the human: the Run waits for the Quota, then asks again.
        if (result.status === "quota_exhausted") return await deps.pause(runId, result.resetsAt);
        if (result.status === "failed") return await handBack(row, "failed", `The Orchestrator failed: ${result.error}`);
        const changes = await changesBetween(row.worktree_path, before, await snapshotWorktree(row.worktree_path));
        if (changes.length) {
          await sweepForbiddenChanges(row.worktree_path, () => false, before.head);
          return await handBack(row, "failed", `The Orchestrator changed files outside the Run Notes, so its answer was not used and they were put back: ${changes.join(", ")}.`);
        }
        if (result.sessionId) session = result.sessionId;
        const parsed = parseDecision(result.summary, offered, goBackTo, assetIds);
        if (!("problem" in parsed)) decision = parsed;
        else {
          lastProblem = parsed.problem;
          prompt = `Your answer is not valid: ${parsed.problem}\n\nAnswer again, with the JSON object alone.\n\n${briefed}`;
        }
      }
      if (!decision) return await handBack(row, "invalid_decision", `The Orchestrator's answer was invalid twice: ${lastProblem}`);
      if (decision.action === "hand_back") return await handBack(row, decision.reason, decision.recommendation);
      if ((redirects(decision) || rejectsAssets(decision)) && earlierRedirections.length >= autopilot!.maxRejections) {
        const now = rejectsAssets(decision)
          ? `reject: ${decision.verdicts.filter((v) => v.action === "reject").map((v) => `Asset ${v.assetId}: ${v.feedback}`).join("; ")}`
          : `${decision.action}${decision.feedback ? `: ${decision.feedback}` : ""}`;
        const history = [...earlierRedirections.map((e, i) => `${i + 1}. ${e.decision}${e.feedback ? `: ${e.feedback}` : ""}`), `${earlierRedirections.length + 1}. (now) ${now}`].join("\n");
        const what = row.kind === "escalation" ? "retry or go back" : "reject";
        return await handBack(row, "cap_reached", `The Orchestrator would ${what} again, after ${earlierRedirections.length} delegated decision${earlierRedirections.length === 1 ? "" : "s"} at this Step:\n${history}`);
      }
      try {
        await deps.decide(
          {
            gateId,
            action: decision.action,
            feedback: redirects(decision) ? decision.feedback : undefined,
            target: decision.action === "go_back" ? decision.target : undefined,
            verdicts: decision.action === "judge" ? decision.verdicts : undefined,
            message: decision.action === "answer" ? (turns?.concluding ? `${decision.message}\n\n${CONCLUDE}` : decision.message) : undefined,
          },
          { by: "orchestrator", reasoning: decision.reasoning },
        );
      } catch (e: any) {
        // Decided meanwhile by the human, or the Run was abandoned: that answer wins, this one is discarded.
        if (control.signal.aborted || (e instanceof GateError && /already decided/.test(e.message))) return;
        await handBack(row, "invalid_decision", `The Gate refused the Orchestrator's decision: ${e?.message ?? e}`);
      }
    } finally {
      working.delete(gateId);
    }
  }

  return {
    async delegate(gateId) {
      try {
        await run(gateId);
      } catch (e: any) {
        console.error(`Gate ${gateId}: the Orchestrator could not decide:`, e?.message ?? e);
        // Whatever went wrong, the Gate is the human's rather than stuck.
        const row = await load(gateId).catch(() => undefined);
        if (row && !row.decided_at && !row.handed_back_reason) await handBack(row, "failed", `The Orchestrator could not decide: ${e?.message ?? e}`).catch(() => {});
      }
    },
    cancel: (gateId) => working.get(gateId)?.abort.abort(),
    cancelRun(runId) {
      for (const w of working.values()) if (w.runId === runId) w.abort.abort();
    },
  };
}
