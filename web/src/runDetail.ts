// What the Run detail shows, worked out from a Run: the Step rail, which Step is selected, what the selected Step's panel
// holds, and the remarks of a Review. Plain data in, plain data out, so the screen only draws it.
import type { Gate, Iteration, Review, RunDetail, StepAttempt } from "./api.js";
import { attemptStatus, stepStatus, verdictStatus, type Status } from "./status.js";

const ORCHESTRATOR_STEP = "orchestrator";

type Step = RunDetail["steps"][number];

/** How a Step's dot on the rail looks: finished, running, waiting for the human, not started (or skipped), failed. */
export type RailMark = "done" | "run" | "wait" | "idle" | "bad";

/** One line of the Step rail. */
export interface RailItem {
  /** The Step's id, or `stepId/name` for a sub-Step (one Agent of a `review` Step); what the URL keeps. */
  key: string;
  label: string;
  /** A sub-Step is indented under its Step. */
  sub: boolean;
  status: Status;
  mark: RailMark;
  /** Iteration and passes, as small print. */
  note: string;
  /** The Runner that works the Step; null for a Step no Agent works. */
  runner: string | null;
  model: string | null;
  /** The effort it ran with; null for the Runner's default (and attempts from before efforts were recorded). */
  effort: string | null;
  /** A Gate or a Conversation: the Run stops there for the human ("you"), as "What will happen" marks it. */
  human: boolean;
  /** Only runs when the Run was given Assets. */
  conditional: boolean;
  /** Where the Step sends the Run when it rejects, and how close its next Escalation is; null when it loops nowhere. */
  loop: RailLoop | null;
}

/**
 * A Step's loop: the Step it goes back to, and the times it sent the work back since the last fresh budget against its
 * limit ("↩ Developer 2 / 3"). A Gate's loop is the human's rejection, which no limit caps.
 */
export interface RailLoop {
  to: string;
  /** `near` when the next rejection opens an Escalation, `spent` once the Step escalated. */
  limit: { rejections: number; max: number; state: "ok" | "near" | "spent" } | null;
}

const titleCase = (s: string) => s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** The Step's name for people: its Agent, "Spec Gate", "Checks". */
export function stepLabel(step: Pick<Step, "id" | "type" | "detail">): string {
  switch (step.type) {
    case "gate":
      return `${titleCase(step.detail ?? step.id)} Gate`;
    case "checks":
      return "Checks";
    case "publish":
      return "Open pull request";
    case "review":
      return "Review";
    case "artist":
      return "Artist";
    default:
      return titleCase(step.detail ?? step.id);
  }
}

/** An Agent's name as the Step attempts record it ("reviewer-a"), for the rail and the Output. */
export function agentLabel(name: string, solo: boolean): string {
  if (name === "reviewer-a" && solo) return "Reviewer";
  const found = /^reviewer-(.)$/.exec(name);
  return found ? `Reviewer ${found[1]!.toUpperCase()}` : titleCase(name);
}

const openGates = (run: RunDetail): Gate[] => run.gates.filter((g) => !g.decidedAt);

/** True when a running Orchestrator attempt is working on `gate`'s Step — the Orchestrator is deciding, not the human. */
export function orchestratorDeciding(gate: Pick<Gate, "stepId" | "decidedAt">, run: { attempts: Pick<StepAttempt, "step" | "stepId" | "status">[] }): boolean {
  if (gate.decidedAt || !gate.stepId) return false;
  return run.attempts.some((a) => a.step === ORCHESTRATOR_STEP && a.status === "running" && a.stepId === gate.stepId);
}

/**
 * The attempts that belong to a Step. One with no `stepId` (a Run from before Workflows were frozen, and the Artist's, which
 * are recorded by Asset) falls back to the Agent's name, which is the Step's type for an `artist` Step.
 */
function attemptsOf(run: RunDetail, step: Step, agent?: string): StepAttempt[] {
  const name = step.detail || step.type;
  return run.attempts.filter((a) => (a.stepId ? a.stepId === step.id : a.step === name) && (!agent || a.step === agent));
}

const pass = (n: number) => `${n} ${n === 1 ? "pass" : "passes"}`;
const MARK_OF: Record<Status["kind"], RailMark> = { running: "run", waiting: "wait", ok: "done", bad: "bad", idle: "idle" };

/** The Step rail: every Step of the Run in Workflow order; a `review` Step is followed by the Agents that reviewed (its sub-Steps). */
export function railOf(run: RunDetail): RailItem[] {
  const openGateMap = new Map(openGates(run).filter((g) => g.stepId).map((g) => [g.stepId!, g]));
  const solo = run.review === "solo";
  const items: RailItem[] = [];
  for (const step of run.steps) {
    const attempts = attemptsOf(run, step);
    const last = attempts.at(-1);
    const gate = openGateMap.get(step.id);
    const waiting = !!gate;
    const deciding = gate ? orchestratorDeciding(gate, run) : false;
    // Checks run one Run at a time across Forgequor: a running Checks Step may be waiting for another Run's.
    const queued = step.type === "checks" && step.status === "running" && run.checksWaitingFor !== null;
    const status: Status = deciding
      ? { kind: "waiting", glyph: "●", label: "The Orchestrator is deciding…" }
      : waiting
        ? { kind: "waiting", glyph: "●", label: "Waiting for you" }
        : queued
          ? { kind: "waiting", glyph: "●", label: `Waiting for Run #${run.checksWaitingFor}'s Checks` }
          : stepStatus(step.status);
    const notes = [`Iteration ${step.iteration}`, ...(step.attempts > 1 ? [pass(step.attempts)] : [])];
    items.push({
      key: step.id,
      label: stepLabel(step),
      sub: false,
      status,
      mark: MARK_OF[status.kind],
      note: notes.join(" · "),
      runner: step.type === "review" ? null : (last?.runner ?? step.runner),
      model: step.type === "review" ? null : (last?.model ?? null),
      effort: step.type === "review" ? null : (last?.effort ?? null),
      human: step.type === "gate" || step.type === "conversation",
      conditional: step.conditional,
      loop: loopOf(run, step),
    });
    if (step.type !== "review") continue;
    // Each Agent's latest attempt of the Step in its current Iteration.
    const latest = new Map<string, StepAttempt>();
    for (const a of attempts.filter((x) => x.iteration === step.iteration)) latest.set(a.step, a);
    for (const [name, a] of latest) {
      const s = attemptStatus(a.status);
      items.push({ key: `${step.id}/${name}`, label: agentLabel(name, solo), sub: true, status: s, mark: MARK_OF[s.kind], note: `Attempt ${a.attempt}`, runner: a.runner, model: a.model, effort: a.effort ?? null, human: false, conditional: false, loop: null });
    }
  }
  return items;
}

function loopOf(run: RunDetail, step: Step): RailLoop | null {
  const target = step.onReject ? run.steps.find((s) => s.id === step.onReject) : undefined;
  if (!target) return null;
  if (step.type === "gate") return { to: stepLabel(target), limit: null };
  const { rejections, maxAttempts: max } = step;
  const state = step.status === "failed" && rejections >= max ? "spent" : rejections + 1 >= max ? "near" : "ok";
  return { to: stepLabel(target), limit: { rejections, max, state } };
}

/** Where the human lands when the URL names no Step: the Step that waits for them, else the one running, else the last one that finished, else the first. */
export function defaultSelection(rail: RailItem[], run: RunDetail): string {
  const gate = openGates(run).find((g) => g.stepId && rail.some((r) => r.key === g.stepId));
  if (gate) return gate.stepId!;
  const top = rail.filter((r) => !r.sub);
  const running = top.find((r) => r.mark === "run");
  if (running) return running.key;
  const failed = top.find((r) => r.mark === "bad");
  if (failed) return failed.key;
  return (top.filter((r) => r.mark === "done").at(-1) ?? top[0])?.key ?? "";
}

/** The Step in view: the one the URL names when the rail has it, else the default. */
export function resolveSelection(rail: RailItem[], wanted: string | null | undefined, run: RunDetail): string {
  return wanted && rail.some((r) => r.key === wanted) ? wanted : defaultSelection(rail, run);
}

/** The rail key one step above or below `key` (arrow keys), staying put at the ends. */
export function neighbour(rail: RailItem[], key: string, by: 1 | -1): string {
  const i = rail.findIndex((r) => r.key === key);
  return rail[Math.min(rail.length - 1, Math.max(0, i + by))]?.key ?? key;
}

/**
 * How a Runner is told in the rail and "Seats used": "claude · claude-sonnet-4-6 · high". The model is the one the Runner
 * reported, else the seat's, else left out (unknown); an effort neither named is "default effort". Empty when no Runner worked.
 */
export const runnerLabel = (u: { runner: string | null; model: string | null; effort: string | null }) =>
  u.runner ? [u.runner, u.model, u.effort ?? "default effort"].filter(Boolean).join(" · ") : "";

/** One seat's use in a Step: who worked, through which Runner, model and effort, how many attempts. */
export interface SeatUse {
  agent: string;
  runner: string;
  model: string | null;
  effort: string | null;
  attempts: number;
}

/** What the panel of the selected Step is made of. */
export interface StepView {
  item: RailItem;
  step: Step;
  /** The sub-Step's Agent name ("reviewer-a") when a sub-Step is selected. */
  agent: string | null;
  attempts: StepAttempt[];
  /** Its Output: one tab per attempt (one per round of a Review), the latest first. */
  tabs: AttemptTab[];
  /** The attempt now running, whose live events the log shows. */
  running: StepAttempt | null;
  seats: SeatUse[];
  /** The Gates this Step opened that no tab shows (the open one among them), oldest first. */
  gates: Gate[];
  /** The Gate waiting for the human at this Step, if any. */
  openGate: Gate | null;
  /** The Feedback the Step works from: the human's reasons for rejecting earlier Iterations. */
  feedback: Iteration[];
  remarks: RemarkTable | null;
}

/** What the panel of the Step `key` shows; null when the Run has no such Step. */
export function stepViewOf(run: RunDetail, key: string): StepView | null {
  const item = railOf(run).find((r) => r.key === key);
  const [id, agent = null] = key.split("/") as [string, string?];
  const step = run.steps.find((s) => s.id === id);
  if (!item || !step) return null;
  const attempts = attemptsOf(run, step, agent ?? undefined);
  const seats = new Map<string, SeatUse>();
  for (const a of attempts) {
    const k = `${a.step}|${a.runner}|${a.model}|${a.effort ?? ""}`;
    const seen = seats.get(k);
    if (seen) seen.attempts++;
    else seats.set(k, { agent: agentLabel(a.step, run.review === "solo"), runner: a.runner, model: a.model, effort: a.effort ?? null, attempts: 1 });
  }
  // A Conversation's own Gates are its turns and the human's answers, which the chat already shows.
  const inThread = (g: Gate) => step.type === "conversation" && g.kind === "conversation" && !!g.decidedAt;
  const gates = agent ? [] : run.gates.filter((g) => g.stepId === step.id && !inThread(g));
  const agentWorks = step.type === "agent" || step.type === "artist" || step.type === "conversation";
  const tabs = tabsOf(run, step, attempts.filter((a) => a.step !== ORCHESTRATOR_STEP), gates);
  const inTabs = new Set(tabs.flatMap((t) => t.followUps.map((f) => (f.kind === "gate" ? f.gate.id : null))));
  return {
    item,
    step,
    agent,
    attempts,
    tabs,
    running: attempts.find((a) => a.status === "running") ?? null,
    seats: [...seats.values()],
    gates: gates.filter((g) => !inTabs.has(g.id)),
    openGate: gates.find((g) => !g.decidedAt) ?? null,
    feedback: agentWorks ? run.iterations.filter((i) => i.feedback && i.number <= step.iteration) : [],
    remarks: step.type === "review" && !agent ? remarksOf(run.reviews.filter((r) => r.stepId === step.id)) : null,
  };
}

type CheckResult = RunDetail["checks"][number];
type GateVerdict = Gate["verdicts"][number];

/**
 * What came after an attempt and sent its Step round again, or stopped it: the Step's own Gate (an Escalation and how the
 * human or the Orchestrator decided it), a failed Check, a Review that asked for changes, another Step's Gate that sent the
 * Run back with Feedback, or an Asset Gate's verdict on the Asset the attempt drew.
 */
export type FollowUp =
  | { kind: "gate"; gate: Gate }
  | { kind: "check"; check: CheckResult }
  | { kind: "review"; review: Review }
  | { kind: "verdict"; gate: Gate; verdict: GateVerdict };

/** One tab of a Step's Output: one attempt, or one round of a Review (Reviewer A, Reviewer B and the Consolidator). */
export interface AttemptTab {
  /** Stable while the Run goes on: the tab's first attempt. */
  key: number;
  /** "Iteration 2 · attempt 3", and the Asset an Artist attempt drew. */
  label: string;
  /** Running while one of its attempts runs, else its last attempt's. */
  status: StepAttempt["status"];
  /**
   * Its attempts, oldest first, each with the Review it wrote (a verdict asked again belongs to the last ask) and what it said
   * about its work (null when the Conversation's thread already shows the turn it wrote).
   */
  rows: { attempt: StepAttempt; review: Review | null; said: string | null }[];
  /** What came after it, oldest first. */
  followUps: FollowUp[];
}

const time = (s: string | null | undefined) => (s ? Date.parse(s) : Number.NaN);
const followUpTime = (f: FollowUp) => time(f.kind === "check" ? f.check.ranAt : f.kind === "review" ? f.review.createdAt : f.gate.openedAt);
/** Decisions that send a Run round again; an approval lets it go on, an abandon ends it. */
const SENDS_BACK: (Gate["decision"] | null)[] = ["reject", "retry", "go_back"];

/**
 * A Step's Output as tabs, the latest first. A Review's attempts of one round share their number, so they share a tab; every
 * other Step's attempt has its own (Runs from before refused attempts were numbered reuse a number after an Escalation).
 */
function tabsOf(run: RunDetail, step: Step, attempts: StepAttempt[], ownGates: Gate[]): AttemptTab[] {
  const groups: StepAttempt[][] = [];
  const rounds = new Map<string, StepAttempt[]>();
  for (const a of attempts) {
    const round = step.type === "review" ? `${a.iteration}/${a.attempt}` : null;
    const found = round ? rounds.get(round) : undefined;
    if (found) found.push(a);
    else {
      groups.push([a]);
      if (round) rounds.set(round, groups.at(-1)!);
    }
  }
  const starts = groups.map((g) => Math.min(...g.map((a) => time(a.startedAt))));
  const tabs: AttemptTab[] = groups.map((rows, i) => ({
    key: rows[0]!.id,
    label: labelOf(run, rows[0]!),
    status: rows.some((a) => a.status === "running") ? "running" : rows.at(-1)!.status,
    rows: rows.map((a, j) => ({
      attempt: a,
      review: rows.slice(j + 1).some((b) => b.step === a.step) ? null : reviewOf(run, step, a),
      said: wroteTurn(run, step, a, nextStart(groups, starts, i)) ? null : a.summary,
    })),
    followUps: sentBackBy(run, step, rows[0]!, starts[i]!, nextStart(groups, starts, i)),
  }));
  // The Step's own decided Gates go to the attempt they followed; the open one stays where the human acts on it.
  for (const g of ownGates.filter((x) => x.decidedAt)) {
    const i = starts.filter((s) => s <= time(g.openedAt)).length - 1;
    if (i >= 0) tabs[i]!.followUps.push({ kind: "gate", gate: g });
  }
  for (const t of tabs) t.followUps.sort((a, b) => followUpTime(a) - followUpTime(b));
  return tabs.reverse();
}

/** Whether a Conversation's attempt wrote a turn of its thread: an Agent turn of its Step came after it, before the next attempt. */
function wroteTurn(run: RunDetail, step: Step, attempt: StepAttempt, until: number | undefined): boolean {
  if (step.type !== "conversation" || attempt.status !== "succeeded") return false;
  const ended = time(attempt.endedAt);
  return run.conversation.some((t) => t.stepId === step.id && t.author === "agent" && time(t.createdAt) >= ended && (until === undefined || time(t.createdAt) < until));
}

/** How a tab is marked: a finished Review round by its final verdict, anything else by its attempts' status. */
export function tabStatus(tab: Pick<AttemptTab, "status" | "rows">): Status {
  const final = tab.rows.find((r) => r.review?.final)?.review;
  return final && tab.status !== "running" ? verdictStatus(final.verdict) : attemptStatus(tab.status);
}

function labelOf(run: RunDetail, a: StepAttempt): string {
  const asset = a.assetId == null ? undefined : run.assets.find((x) => x.id === a.assetId);
  return [`Iteration ${a.iteration}`, `attempt ${a.attempt}`, asset?.name].filter(Boolean).join(" · ");
}

function reviewOf(run: RunDetail, step: Step, a: StepAttempt): Review | null {
  if (step.type !== "review") return null;
  return run.reviews.filter((r) => r.stepId === step.id && r.iteration === a.iteration && r.attempt === a.attempt && r.author === a.step).at(-1) ?? null;
}

/** When the Step went again after group `i`: the next attempt's start (at the same Asset, for the Artist); undefined when none did. */
function nextStart(groups: StepAttempt[][], starts: number[], i: number): number | undefined {
  const asset = groups[i]![0]!.assetId;
  const j = groups.findIndex((g, k) => k > i && g[0]!.assetId === asset);
  return j < 0 ? undefined : starts[j];
}

/** What, between an attempt and the Step's next one, sent the Run back to it. Only an attempt that was followed by another was sent back. */
function sentBackBy(run: RunDetail, step: Step, first: StepAttempt, from: number, until: number | undefined): FollowUp[] {
  if (until === undefined) return [];
  const within = (s: string | null | undefined) => time(s) >= from && time(s) < until;
  if (step.type === "artist") {
    return run.gates.flatMap((gate) => {
      const verdict = gate.kind === "asset" && within(gate.openedAt) ? gate.verdicts.find((v) => v.assetId === first.assetId && v.verdict === "reject") : undefined;
      return verdict ? [{ kind: "verdict" as const, gate, verdict }] : [];
    });
  }
  if (step.type !== "agent") return [];
  return [
    ...run.checks.filter((c) => c.exitStatus !== 0 && within(c.ranAt)).map((check) => ({ kind: "check" as const, check })),
    ...run.reviews.filter((r) => r.final && r.verdict === "changes requested" && within(r.createdAt)).map((review) => ({ kind: "review" as const, review })),
    ...run.gates.filter((g) => g.stepId !== step.id && SENDS_BACK.includes(g.decision) && within(g.openedAt)).map((gate) => ({ kind: "gate" as const, gate })),
  ];
}

/** The Gate's name for the bar and the history. */
export function gateTitle(gate: Pick<Gate, "kind">): string {
  const titles: Record<Gate["kind"], string> = {
    final: "Final Gate",
    asset: "Asset Gate",
    review: "Review disagreement",
    spec: "Spec Gate",
    conversation: "Conversation Gate",
    escalation: "Escalation",
  };
  return titles[gate.kind];
}

// ---- Remarks of a Review ----

/** One remark: a finding of the Consolidator's (or the only Reviewer's) Review, or one it dropped. */
export interface Remark {
  id: string;
  text: string;
  /** `file:line`, when the remark starts with one. */
  where: string | null;
  dropped: boolean;
  /** What each Reviewer of a duo Review said about it: asked for a change, or let it pass. Empty for a solo Review. */
  votes: { reviewer: string; vote: "change" | "pass" }[];
  /** The Reviewers did not vote the same way. */
  disputed: boolean;
}

export interface RemarkTable {
  remarks: Remark[];
  /** What the Consolidator recommends the human decide, when it did. */
  recommendation: string | null;
  verdict: Review["verdict"];
}

interface Finding {
  text: string;
  where: string | null;
}

/** The bullet items under a heading ("Findings:", "Dropped:") of a Review's text; "None." counts as nothing. */
export function itemsUnder(body: string, heading: string): Finding[] {
  const lines = body.split("\n");
  const start = lines.findIndex((l) => new RegExp(`^[ \\t*_#>-]*${heading}[ \\t*_]*:`, "i").test(l));
  if (start < 0) return [];
  const items: string[] = [];
  const first = lines[start]!.replace(new RegExp(`^[ \\t*_#>-]*${heading}[ \\t*_]*:[ \\t*_]*`, "i"), "").trim();
  if (first) items.push(first);
  let open = items.length > 0;
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) {
      open = false; // a blank line ends the item
      continue;
    }
    if (/^[ \t*_#>-]*[A-Z][A-Za-z ]{1,20}[ \t*_]*:/.test(line) && !/^\s*[-*]\s/.test(line)) break; // the next heading
    const bullet = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) {
      items.push(bullet[1]!.trim());
      open = true;
    } else if (open) items[items.length - 1] += ` ${line.trim()}`;
  }
  return items
    .filter((t) => t && !/^none\.?$/i.test(t))
    .map((t) => {
      const found = /^`?([^\s`]+:\d+(?:[-–]\d+)?)`?\s*[-–—:]\s*([\s\S]*)$/.exec(t);
      return found ? { where: found[1]!, text: found[2]!.trim() } : { where: null, text: t };
    });
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? []);
/** Two findings are the same remark when they point at the same place, or say mostly the same words. */
function sameRemark(a: Finding, b: Finding): boolean {
  if (a.where && b.where) return a.where === b.where;
  const [x, y] = [words(a.text), words(b.text)];
  const common = [...x].filter((w) => y.has(w)).length;
  return common > 0 && common / Math.min(x.size, y.size) >= 0.6;
}

/** What the Consolidator recommends: from its "Recommendation:" line to the end of its Review. */
export function recommendationOf(body: string): string | null {
  const found = /^[ \t*_#>-]*recommendation[ \t*_]*:[ \t*_]*([\s\S]*)$/im.exec(body);
  return found?.[1]?.trim() || null;
}

/**
 * The remarks of the Reviews of a `review` Step's latest attempt: the Review the Run acts on gives the remarks (its
 * findings, then what it dropped), and in a duo Review each Reviewer's Review gives that Reviewer's vote on it.
 * Null when the Step has no Review yet.
 */
export function remarksOf(reviews: Review[]): RemarkTable | null {
  const latest = reviews.reduce((n, r) => Math.max(n, r.iteration * 1000 + r.attempt), -1);
  const current = reviews.filter((r) => r.iteration * 1000 + r.attempt === latest);
  const final = current.find((r) => r.final);
  if (!final) return null;
  const reviewers = current.filter((r) => !r.final);
  const letter = (author: string) => /^reviewer-(.)$/.exec(author)?.[1]?.toUpperCase() ?? author;
  const said = reviewers.map((r) => ({ reviewer: letter(r.author), findings: itemsUnder(r.body, "findings") }));
  const make = (f: Finding, n: number, dropped: boolean): Remark => {
    const votes = said.map((s) => ({ reviewer: s.reviewer, vote: s.findings.some((x) => sameRemark(x, f)) ? ("change" as const) : ("pass" as const) }));
    return { id: `R${n}`, ...f, dropped, votes, disputed: new Set(votes.map((v) => v.vote)).size > 1 };
  };
  const kept = itemsUnder(final.body, "findings").map((f, i) => make(f, i + 1, false));
  const dropped = itemsUnder(final.body, "dropped").map((f, i) => make(f, kept.length + i + 1, true));
  return { remarks: [...kept, ...dropped], recommendation: recommendationOf(final.body), verdict: final.verdict };
}
