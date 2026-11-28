import type pg from "pg";
import { describeDuration } from "../duration.js";
import type { StepResult } from "../runner/runner.js";
import { InvalidAutopilotError } from "./errors.js";
import { readReviewBrief, snapshotWorktree, changesBetween } from "./workspace.js";
import { sweepForbiddenChanges } from "./deliverables.js";
import { createRunRecords } from "./run-records.js";
import type { AgentSeat } from "./workflow.js";
import type { AutopilotSettings, Gate, GateAction, GateKind, HandBackReason, RunUpdate } from "./types.js";

/** The name of the Orchestrator's attempts in a Run's record. */
export const ORCHESTRATOR_STEP = "orchestrator";

/** The Gate kinds an Orchestrator answers so far. The others wait for the human whatever the Run's settings say. */
export const DELEGATED_KINDS: readonly GateKind[] = ["final"];

export const DEFAULT_MAX_REJECTIONS = 3;
export const DEFAULT_MAX_TURNS = 6;

/** What `POST /api/runs` gives for Autopilot; validated by `parseAutopilot`. */
export interface AutopilotInput {
  enabled?: boolean;
  directives?: string;
  keepHuman?: string[];
  maxRejections?: number;
  maxTurns?: number;
}

const positiveInteger = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 1;

/**
 * The Autopilot settings a Run is launched with, checked: null when Autopilot is not asked for. Throws an
 * InvalidAutopilotError naming what is wrong (an unknown Gate kind, a cap that is not a positive whole number).
 */
export function parseAutopilot(given: unknown, gateKinds: readonly string[]): AutopilotSettings | null {
  if (given === undefined || given === null) return null;
  if (typeof given !== "object" || Array.isArray(given)) throw new InvalidAutopilotError("autopilot must be an object: { enabled, directives, keepHuman, maxRejections, maxTurns }.");
  const input = given as Record<string, unknown>;
  if (typeof input.enabled !== "boolean") throw new InvalidAutopilotError("autopilot.enabled must be true or false.");
  if (!input.enabled) return null;
  if (input.directives !== undefined && input.directives !== null && typeof input.directives !== "string") throw new InvalidAutopilotError("autopilot.directives must be text.");
  const keepHuman = input.keepHuman ?? [];
  if (!Array.isArray(keepHuman)) throw new InvalidAutopilotError(`autopilot.keepHuman must be a list of Gate kinds (${gateKinds.join(", ")}).`);
  for (const kind of keepHuman) {
    if (typeof kind !== "string" || !gateKinds.includes(kind)) throw new InvalidAutopilotError(`"${String(kind)}" is not a Gate kind; the Gate kinds are ${gateKinds.join(", ")}.`);
  }
  for (const [name, fallback] of [["maxRejections", DEFAULT_MAX_REJECTIONS], ["maxTurns", DEFAULT_MAX_TURNS]] as const) {
    const cap = input[name];
    if (cap !== undefined && cap !== null && !positiveInteger(cap)) throw new InvalidAutopilotError(`autopilot.${name} must be a whole number of at least 1 (default ${fallback}).`);
  }
  return {
    directives: ((input.directives as string | undefined) ?? "").trim(),
    keepHuman: [...new Set(keepHuman as GateKind[])],
    maxRejections: (input.maxRejections as number | undefined) ?? DEFAULT_MAX_REJECTIONS,
    maxTurns: (input.maxTurns as number | undefined) ?? DEFAULT_MAX_TURNS,
  };
}

/** Whether the Orchestrator answers a Gate of this kind on a Run with these settings. */
export const delegates = (autopilot: AutopilotSettings | null, kind: GateKind): boolean => !!autopilot && DELEGATED_KINDS.includes(kind) && !autopilot.keepHuman.includes(kind);

/** What the Orchestrator decided: the Gate's own choices, or giving the Gate back. */
export type Decision =
  | { action: "approve" | "reject"; feedback?: string; reasoning: string }
  | { action: "hand_back"; reason: Extract<HandBackReason, "no_recommendation" | "abandon_suggested">; recommendation: string };

/** The Gate actions the Orchestrator can take at a Gate it is offered: abandoning is never one of them. */
export function delegableActions(gate: Pick<Gate, "actions">): GateAction[] {
  return gate.actions.filter((a) => a === "approve" || a === "reject");
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** Reads the Orchestrator's answer: one JSON object, alone or in a code fence. Returns the decision, or what is wrong with the answer. */
export function parseDecision(answer: string, offered: readonly GateAction[]): Decision | { problem: string } {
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
  if (given.action !== "approve" && given.action !== "reject") return { problem: `"action" is one of: ${choices}.` };
  if (!offered.includes(given.action)) return { problem: `This Gate does not offer "${given.action}". "action" is one of: ${choices}.` };
  const reasoning = text(given.reasoning);
  if (!reasoning) return { problem: `"reasoning" is required: say why, in a few sentences.` };
  if (given.action === "approve") return { action: "approve", reasoning };
  const feedback = text(given.feedback);
  if (!feedback) return { problem: `A reject needs a "feedback" saying what to change.` };
  return { action: "reject", feedback, reasoning };
}

const INSTRUCTIONS = `You are the Orchestrator of a Forgequor Run on Autopilot: the human delegated to you the decisions they would take at the Run's Gates.

You decide as the human would, on the evidence, holding the work to their Directives. You read what the other Agents produced (the Run Notes, the Review Brief, the Reviews, the Checks, the code and its diff) and you do not decide on a summary alone.

You are read-only: you change nothing in the worktree. You never abandon a Run and never merge a pull request; those stay the human's. When you have no logical recommendation, or you think the Run should not go on, give the Gate back to the human with what you recommend.

You answer with ONE JSON object and nothing else.`;

/** What the Orchestrator is told it answers with, for the Gate's choices. */
function answerFormat(offered: readonly GateAction[]): string {
  const lines = [`{"action": "approve", "reasoning": "why, in a few sentences"}`];
  if (offered.includes("reject")) lines.push(`{"action": "reject", "feedback": "what the Developer must change", "reasoning": "why"}`);
  lines.push(`{"action": "hand_back", "reason": "no_recommendation" | "abandon_suggested", "recommendation": "what you would do, and why"}`);
  return lines.join("\n");
}

/** One earlier decision of the Orchestrator, as a new session is told about it. */
interface Earlier {
  kind: string;
  step: string | null;
  decision: string;
  feedback: string | null;
  reasoning: string | null;
}

const bullet = (e: Earlier, i: number) => `${i + 1}. ${e.kind} Gate${e.step ? ` of Step "${e.step}"` : ""}: ${e.decision}${e.feedback ? ` with Feedback: ${e.feedback}` : ""}${e.reasoning ? ` (your reasoning: ${e.reasoning})` : ""}`;

/** What `createOrchestrator` needs of the Forge core. */
export interface OrchestratorDeps {
  pool: pg.Pool;
  /** The Runner the Run's Orchestrator seat works through, or why it has none. */
  seatOf(runId: number): Promise<{ seat: AgentSeat | null; problem?: string }>;
  /** What the Gate offers (its kind's actions for this Gate). */
  actionsOf(gateId: number): Promise<GateAction[]>;
  /** Carries out a decision exactly as a human's, through the Gate. Throws a GateError when the Gate is already decided. */
  decide(input: { gateId: number; action: GateAction; feedback?: string }, by: { by: "orchestrator"; reasoning: string }): Promise<unknown>;
  /** Tells the human a Gate is theirs after all. */
  handedBack(runId: number, gate: Gate, reason: HandBackReason): Promise<void>;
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

export function createOrchestrator(deps: OrchestratorDeps): Orchestrator {
  const { pool } = deps;
  const working = new Map<number, { runId: number; abort: AbortController }>();

  async function load(gateId: number) {
    const { rows } = await pool.query(
      `SELECT g.id AS gate_id, g.run_id, g.iteration, g.step, g.kind, g.reason, g.evidence, g.decided_at, g.handed_back_reason,
              r.state, r.autopilot, r.orchestrator_session, r.worktree_path, r.title, r.task, p.default_branch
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

  async function rejectionsAt(runId: number, step: string | null): Promise<Earlier[]> {
    return (await earlierDecisions(runId)).filter((e) => e.decision === "reject" && e.step === step);
  }

  /** The Gate's evidence and the Run's material, as the Orchestrator reads them. */
  async function briefing(row: Record<string, any>, offered: readonly GateAction[], rejections: number): Promise<string> {
    const autopilot = row.autopilot as AutopilotSettings;
    const runId = Number(row.run_id);
    const { rows: checks } = await pool.query("SELECT command, exit_status, output FROM check_results WHERE run_id = $1 AND iteration = $2 ORDER BY id", [runId, row.iteration]);
    const review = await createRunRecords(pool, runId, row.iteration).finalReview();
    const brief = row.worktree_path ? readReviewBrief(row.worktree_path) : null;
    const parts = [
      `Directives from the human:\n${autopilot.directives || "(none)"}`,
      `The Run: "${row.title}"\n\nTask:\n${row.task}`,
      `A ${row.kind} Gate is open. ${row.reason}${row.evidence ? `\n\nEvidence:\n${row.evidence}` : ""}`,
      brief ? `Review Brief the Developer wrote:\n${brief.trim()}` : "The Developer wrote no Review Brief.",
      checks.length
        ? `Checks of this Iteration:\n${checks.map((c) => `- ${c.command}: ${c.exit_status === 0 ? "passed" : `FAILED (exit ${c.exit_status ?? "killed"})\n${String(c.output).slice(-1500)}`}`).join("\n")}`
        : "The Project has no Checks.",
      review ? `The Review the Run acted on (${review.verdict}):\n${review.body}` : "The Run was not reviewed.",
      `Where the Run's material lives: your working directory is the Run's worktree, on the Run's branch. The change is \`git diff origin/${row.default_branch}...HEAD\`. The Agents' notes (spec, transcripts, Reviews) are in \`.forgequor/\`. You may read anything; you may change nothing outside \`.forgequor/\`.`,
      `Rejections you already made at this Step: ${rejections} of ${autopilot.maxRejections} allowed; one more past that cap goes to the human.`,
      `Your choices:\n${answerFormat(offered)}`,
    ];
    return parts.join("\n\n");
  }

  async function startAttempt(row: Record<string, any>, seat: AgentSeat) {
    const records = createRunRecords(pool, Number(row.run_id), row.iteration);
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM step_attempts WHERE run_id = $1 AND step = $2", [row.run_id, ORCHESTRATOR_STEP]);
    const attemptId = await records.startAttempt({ step: ORCHESTRATOR_STEP, attempt: rows[0].n + 1, runner: seat.runnerName, model: seat.model, effort: seat.effort, stepId: row.step ?? undefined });
    return { records, attemptId };
  }

  /** One call to the Orchestrator's Runner, recorded as an attempt. Aborted when the human decides first or the Run is abandoned. */
  async function call(row: Record<string, any>, seat: AgentSeat, prompt: string, session: { start: true } | { resume: string }, signal: AbortSignal): Promise<StepResult> {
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
    try {
      result = await seat.runner.run(
        { instructions: INSTRUCTIONS, prompt, cwd: row.worktree_path, model: seat.model, effort: seat.effort, readonly: true, session, signal: abort.signal },
        (e) => {
          if (e.raw) log.push(e.raw);
          deps.emit({ type: "progress", runId: Number(row.run_id), attemptId, kind: e.kind, summary: e.summary });
        },
      );
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
    if (timedOut && result.status === "failed") result = { status: "failed", error: `The Orchestrator timed out after ${describeDuration(deps.stepTimeoutMs)} and was killed.` };
    await records.finishAttempt(attemptId, result, log.join("\n"));
    deps.changed(Number(row.run_id));
    return result;
  }

  /** Asks for a decision in the Run's one session: resumed, or started again (told what was decided before) when the Runner lost it. */
  async function ask(row: Record<string, any>, seat: AgentSeat, prompt: string, signal: AbortSignal): Promise<StepResult> {
    const runId = Number(row.run_id);
    let session: { start: true } | { resume: string } = row.orchestrator_session ? { resume: row.orchestrator_session } : { start: true };
    let result = await call(row, seat, prompt, session, signal);
    if (result.status === "failed" && result.sessionLost && "resume" in session) {
      const earlier = await earlierDecisions(runId);
      const seed = `You are taking over a Run whose earlier conversation you no longer remember. The decisions you took so far:\n${earlier.length ? earlier.map(bullet).join("\n") : "(none yet)"}\n\n${prompt}`;
      session = { start: true };
      result = await call(row, seat, seed, session, signal);
    }
    if (result.status === "succeeded" && result.sessionId) {
      await pool.query("UPDATE runs SET orchestrator_session = $2 WHERE id = $1", [runId, result.sessionId]);
      row.orchestrator_session = result.sessionId;
    }
    return result;
  }

  async function handBack(row: Record<string, any>, reason: HandBackReason, recommendation: string | null) {
    const { rows } = await pool.query(
      "UPDATE gates SET handed_back_reason = $2, handed_back_recommendation = $3 WHERE id = $1 AND decided_at IS NULL RETURNING id",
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
      const offered = delegableActions({ actions: await deps.actionsOf(gateId) });
      const earlierRejections = await rejectionsAt(runId, row.step);
      let prompt = await briefing(row, offered, earlierRejections.length);
      const before = await snapshotWorktree(row.worktree_path);
      let decision: Decision | undefined;
      let lastProblem = "";
      for (let tries = 0; tries < 2 && !decision; tries++) {
        const result = await ask(row, seat, prompt, control.signal);
        if (control.signal.aborted) return;
        if (result.status === "quota_exhausted") return await handBack(row, "failed", `The Orchestrator's Quota is used up${result.resetsAt ? ` until ${result.resetsAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}.`);
        if (result.status === "failed") return await handBack(row, "failed", `The Orchestrator failed: ${result.error}`);
        const changes = await changesBetween(row.worktree_path, before, await snapshotWorktree(row.worktree_path));
        if (changes.length) {
          await sweepForbiddenChanges(row.worktree_path, () => false, before.head);
          return await handBack(row, "failed", `The Orchestrator changed files outside the Run Notes, so its answer was not used and they were put back: ${changes.join(", ")}.`);
        }
        const parsed = parseDecision(result.summary, offered);
        if (!("problem" in parsed)) decision = parsed;
        else {
          lastProblem = parsed.problem;
          prompt = `Your answer is not valid: ${parsed.problem}\n\nAnswer again, with the JSON object alone.`;
        }
      }
      if (!decision) return await handBack(row, "invalid_decision", `The Orchestrator's answer was invalid twice: ${lastProblem}`);
      if (decision.action === "hand_back") return await handBack(row, decision.reason, decision.recommendation);
      if (decision.action === "reject" && earlierRejections.length >= autopilot!.maxRejections) {
        const history = [...earlierRejections.map((e, i) => `${i + 1}. ${e.feedback}`), `${earlierRejections.length + 1}. (now) ${decision.feedback}`].join("\n");
        return await handBack(row, "cap_reached", `The Orchestrator would reject again, after ${earlierRejections.length} delegated rejection${earlierRejections.length === 1 ? "" : "s"} at this Step:\n${history}`);
      }
      try {
        await deps.decide({ gateId, action: decision.action, feedback: decision.action === "reject" ? decision.feedback : undefined }, { by: "orchestrator", reasoning: decision.reasoning });
      } catch (e: any) {
        // Decided meanwhile by the human, or the Run was abandoned: that answer wins, this one is discarded.
        if (control.signal.aborted || e?.constructor?.name === "GateError") return;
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
