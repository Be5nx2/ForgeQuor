/**
 * The shapes the Forge interface takes and returns, and so the shapes of the HTTP API. This module imports nothing: the
 * web UI type-checks against it too, so the server and the UI can never disagree (over JSON, a Date arrives as a string).
 * It imports only types, and only from the Runner port, which imports nothing.
 */
import type { Consumption, QuotaReading } from "../runner/runner.js";

export type { QuotaReading, QuotaWindow } from "../runner/runner.js";

export interface Project {
  id: number;
  name: string;
  localPath: string;
  remoteOwner: string;
  remoteName: string;
  defaultBranch: string;
  checks: string[];
  /**
   * Commands run instead of the Checks on each attempt, unless the change touches a Wide Path (empty: the Checks always
   * run). They get the Run's base as `FORGEQUOR_BASE_REF`, e.g. `npx vitest run --changed $FORGEQUOR_BASE_REF`.
   */
  quickChecks: string[];
  /** Repository paths (a file, or a folder and everything under it) whose change makes the Checks run instead of the Quick Checks. */
  widePaths: string[];
  /** Commands run in a Run's new worktree, in order, before the Developer. */
  setup: string[];
  maxConcurrentRuns: number;
  /** The Art Direction document, relative to the repository. */
  artDirectionPath: string;
  /** Where an `assets` Run commits its Assets, relative to the repository. */
  artFolder: string;
  /** Where the Project keeps its decision records (ADRs), relative to the repository. */
  decisionsFolder: string;
  /** The Skill Packs picked on top of `shared`, in the order they are placed. */
  skillPacks: string[];
  /** How many of its Runs are Archived (what "purge now" would delete). */
  archivedRuns: number;
  /** When its removal began; set until the removal finishes, so a Project that still shows it was interrupted. */
  removingSince: Date | null;
}

/** What the removal confirmation shows: how many Runs go, which ones are active (and would have to be abandoned), how many are Archived. */
export interface RemovalPreview {
  runs: number;
  activeRuns: Array<{ id: number; title: string; state: RunState; prNumber: number | null; prUrl: string | null }>;
  archivedRuns: number;
}

/** The Art Direction facts of a Project and the images a Run form can offer as references. */
export interface ArtInfo {
  present: boolean;
  defaultSize: { width: number; height: number } | null;
  references: string[];
  images: string[];
}

/** One thing wrong with a Workflow file, and where: a path such as `steps[1].needs[0]`, and the 1-based line and column. */
export interface WorkflowError {
  path: string;
  line?: number;
  column?: number;
  message: string;
}

/** How a Run's change is reviewed: by one Reviewer (solo), or by two whose Reviews a Consolidator merges (duo). */
export type ReviewMode = "solo" | "duo";

/** A Workflow a Run form can offer, from Forgequor or from the Project's own `forgequor/workflows/` folder. */
export interface WorkflowOption {
  name: string;
  description: string;
  /** What the human gives at launch: the Run form asks for each. Empty for an invalid Workflow. */
  inputs: ("task" | "assets" | "review" | "branches")[];
  /** The review mode the Run form preselects, when the Workflow takes the `review` input. */
  reviewDefault?: ReviewMode | null;
  origin: "built-in" | "project";
  /** Why the Workflow cannot be launched; empty when it can. */
  errors: WorkflowError[];
  /** The Project file it comes from, or null for a built-in. */
  file: string | null;
  /** A Project Workflow named like a built-in one, which it replaces. */
  overrides: boolean;
  /** Its Steps in Workflow order; empty when the file does not parse. */
  steps: WorkflowStepSummary[];
  /** Its YAML text (a built-in Workflow's file, a Project Workflow's file as last fetched). */
  yaml: string;
}

/** One Step of a Workflow as the Workflows page shows it. */
export interface WorkflowStepSummary {
  id: string;
  type: string;
  /** The Agent an agent or conversation Step names, else null. */
  agent: string | null;
  needs: string[];
  /** The input whose absence skips the Step, else null. */
  when: string | null;
}

/** The answer of `POST /api/workflows/validate`: valid exactly when `errors` is empty. */
export interface WorkflowValidation {
  valid: boolean;
  errors: WorkflowError[];
}

/** The Workflows a Project can launch. `problem` says why the Project's own could not be read (then only built-ins are listed). */
export interface WorkflowList {
  workflows: WorkflowOption[];
  problem: string | null;
}

export type RunState = "queued" | "running" | "waiting" | "paused" | "approved" | "merged" | "closed" | "abandoned";
export type GateKind = "final" | "escalation" | "asset" | "review" | "conversation" | "spec";
/** What a Gate records as decided. */
export type GateDecision = "approve" | "reject" | "abandon" | "retry" | "go_back" | "answer" | "confirm";
/** `judge` is the verdicts of an Asset Gate: its decision is recorded as approve when every Asset was approved, reject when any was not. */
/** `answer` replies to the questions at a Conversation Gate (the message is its Feedback); `confirm` accepts the summary the Agent proposed there. */
export type GateAction = "approve" | "reject" | "abandon" | "judge" | "retry" | "go_back" | "answer" | "confirm";

/** What a Run on Autopilot was launched with, frozen with it. */
export interface AutopilotSettings {
  /** What speaks for the human to the Orchestrator at every decision; empty when none was given. */
  directives: string;
  /** The Gate kinds Autopilot leaves to the human. */
  keepHuman: GateKind[];
  /** Delegated rejections allowed per Workflow Step before the Gate is handed back to the human. */
  maxRejections: number;
  /** Delegated answers to the Griller before it is told to conclude. */
  maxTurns: number;
}

/** Why the Orchestrator gave a Gate back to the human. */
export type HandBackReason = "no_recommendation" | "cap_reached" | "invalid_decision" | "failed" | "abandon_suggested";

export interface Run {
  id: number;
  projectId: number;
  /** Name of the Workflow the Run follows. */
  workflow: string;
  /** The Run's current Iteration, from 1; each rejection at a Gate starts the next. */
  iteration: number;
  title: string;
  task: string;
  trackerRef: string | null;
  /** How the Run is reviewed; null when its Workflow has no review. */
  review: ReviewMode | null;
  state: RunState;
  branch: string | null;
  worktreePath: string | null;
  /** The branch the Run starts from and whose pull request it targets; null for the Project's default branch (as it is when the Run starts). */
  baseBranch: string | null;
  prNumber: number | null;
  prUrl: string | null;
  /** When a Paused Run restarts its current Step (the Runner's Quota reset time); null otherwise. */
  resumeAt: Date | null;
  createdAt: Date;
  /** When the Run was archived (its worktree and local branch removed); null until then. A Run keeps the state it ended in. */
  archivedAt: Date | null;
  /** The Autopilot settings the Run was launched with; null for a Run the human answers themself. */
  autopilot: AutopilotSettings | null;
  /** When the human took the Run over, ending Autopilot for the rest of it; null when they did not. */
  takenOverAt: Date | null;
}

export interface StepAttempt {
  id: number;
  iteration: number;
  step: string;
  /** The Workflow Step the attempt belongs to; null for a Run from before Workflows were frozen. */
  stepId: string | null;
  attempt: number;
  runner: string;
  model: string | null;
  /** The effort the attempt ran with; null for the Runner's default, and for attempts from before efforts were recorded. */
  effort: string | null;
  /** The Asset an Artist attempt worked on. */
  assetId: number | null;
  /** `refused`: the Runner succeeded but Forgequor did not keep the work (files put back, invalid input), `error` saying why. */
  status: "running" | "succeeded" | "failed" | "quota_exhausted" | "refused";
  startedAt: Date;
  endedAt: Date | null;
  summary: string | null;
  error: string | null;
  quotaResetsAt: Date | null;
  eventLog: string;
  /** What the attempt used of its Runner; null when there was nothing to count, and while it runs. */
  consumption: Consumption | null;
}

export interface CheckResult {
  id: number;
  iteration: number;
  /** The Developer attempt whose work this Check validated. */
  attempt: number;
  command: string;
  /** Null when the command was killed. */
  exitStatus: number | null;
  output: string;
  ranAt: Date;
}

export interface Gate {
  id: number;
  runId: number;
  /** The Iteration of its Run the Gate was opened in. */
  iteration: number;
  /** The Workflow Step that opened it; null for a Run from before Workflows were frozen. */
  stepId: string | null;
  kind: GateKind;
  reason: string;
  evidence: string | null;
  /** What the human can do here. A final Gate may be approved or rejected with Feedback; an Asset Gate judged; an Escalation abandoned (and retried or gone back from, see `redo`). */
  actions: GateAction[];
  /**
   * What an open Escalation also offers besides what `actions` lists: `retry` (the Step that failed runs again, or the Run
   * goes on from where it stands when no Step is named) and, when `goBack` lists a Step, `go_back` to it. Null for
   * every other Gate, and once decided.
   */
  redo: { goBack: GoBackChoice[] } | null;
  /** The human's written reason, when the Gate was rejected, or the Feedback given to a retry or a go back. */
  feedback: string | null;
  /** The verdict on each Asset, once an Asset Gate was judged. */
  verdicts: GateVerdict[];
  openedAt: Date;
  decidedAt: Date | null;
  /** What was decided: approve or reject (an Asset Gate judged by verdicts is approve when all were approved), or abandon. */
  decision: GateDecision | null;
  /** Who decided: the human, or the Orchestrator (a Delegated Decision). Decisions from before Autopilot read as human. */
  decidedBy: "human" | "orchestrator";
  /** The Orchestrator's written reasoning, for a Delegated Decision. */
  reasoning: string | null;
  /** Set when the Orchestrator gave the Gate back: why, and what it recommends. The Gate then waits for the human like any other. */
  handedBack: { reason: HandBackReason; recommendation: string | null } | null;
}

/** A done Step an Escalation can go back to. */
export interface GoBackChoice {
  stepId: string;
  type: StepState["type"];
  /** The Agent's name for an Agent Step, the Gate kind for a Gate; null for the others. */
  detail: string | null;
}

/** One pass through the produce → review loop; the Feedback is what started it (null for the first). */
export interface Iteration {
  number: number;
  /** At a final Gate, the human's Feedback; at an Asset Gate, each rejected Asset's Feedback, one line each, as `name: Feedback`. */
  feedback: string | null;
}

/** Where a Step of a Run stands: waiting for what it needs, running, done, skipped (its `when` input was missing), or failed (it opened an Escalation). */
export type StepStatus = "waiting" | "running" | "done" | "skipped" | "failed";

/** One Step of a Run's Workflow in its current Iteration, as the Run detail lists it, in Workflow order. */
export interface StepState {
  /** The Step's id in the Workflow. */
  id: string;
  type: "agent" | "conversation" | "checks" | "gate" | "publish" | "artist" | "review";
  /** The Agent's name for an Agent Step, the Gate kind for a Gate; null for the others. */
  detail: string | null;
  /** The ids of the Steps that must be done or skipped before this one starts. */
  needs: string[];
  iteration: number;
  status: StepStatus;
  /** How many passes the Step has finished in this Iteration; automatic loop-backs count against its `max_attempts`. */
  attempts: number;
  /** The Step it loops back to when it rejects (`on_reject`); null when it names none. */
  onReject: string | null;
  /** How many send backs its loop allows before an Escalation (`max_attempts`). */
  maxAttempts: number;
  /** The times the Step sent the work back since the human last gave it a fresh budget (retry, go back): what `maxAttempts` caps. */
  rejections: number;
  /** The Step only runs when the Run has its `when` input (Assets). */
  conditional: boolean;
  /** The Runner its seat works through, from the Run's seats; null for a Step no single seat works (a review, Checks, a Gate). */
  runner: string | null;
}

/** A Review's verdict: the change passes, or the Developer must rework it; only the Consolidator can find a disagreement it cannot settle. */
export type ReviewVerdict = "pass" | "changes requested" | "disagreement";

/** One Review written during a Run, as kept in its Run Notes. */
export interface Review {
  id: number;
  iteration: number;
  /** The `review` Step that asked for it. */
  stepId: string;
  /** The attempt of that Step. */
  attempt: number;
  /** Who wrote it: the seat of the Reviewer ("reviewer-a"). */
  author: string;
  verdict: ReviewVerdict;
  /** The Review's text, without its verdict line. */
  body: string;
  /** The Review the Run acts on, as opposed to one that only went into it. */
  final: boolean;
  /** The commit it read (the branch head when its round started); null for a Review recorded before Reviews kept it. */
  commit: string | null;
  createdAt: Date;
}

/** One message of a Conversation Gate's chat: the Agent's questions or proposed summary, or the human's reply. */
export interface ConversationTurn {
  id: number;
  /** The conversation Step it belongs to. */
  stepId: string;
  author: "agent" | "human";
  /** What the Agent said (a round of questions, or a proposed summary), or what the human did (answered, confirmed, or reopened it with Feedback). */
  kind: "questions" | "summary" | "answer" | "confirm" | "feedback";
  body: string;
  /** Who gave a human turn: the human, or the Orchestrator for them (an answer or a confirmation it decided on Autopilot). Null for an Agent's turn. */
  answeredBy: "human" | "orchestrator" | null;
  createdAt: Date;
}

/** A Run Note kept in the database when its Run was Archived; `path` is relative to the Run Notes folder, with `/` separators. */
export interface RunNoteInfo {
  path: string;
  size: number;
}

export interface RunNote extends RunNoteInfo {
  content: string;
}

export interface RunDetail extends Run {
  /** How many commits the Run's branch has beyond its base: what the human can try in the Project's own checkout. */
  commits: number;
  /** The Run's Steps in Workflow order, as they stand in its current Iteration. */
  steps: StepState[];
  /** The Asset Requests of an `assets` Run and where each stands; empty for other Workflows. */
  assets: Asset[];
  iterations: Iteration[];
  /** The text Run Notes kept when the Run was Archived (its worktree is gone); empty before. */
  runNotes: RunNoteInfo[];
  /** Every Review of the Run, oldest first. */
  reviews: Review[];
  /** What was said at the Run's Conversation Gates, oldest first. */
  conversation: ConversationTurn[];
  attempts: StepAttempt[];
  checks: CheckResult[];
  /** While its Checks wait for their turn, the Run whose Checks are running now (one Run at a time); null otherwise. */
  checksWaitingFor: number | null;
  gates: Gate[];
}

/** An Approved Run, with its Project's name, as the merge list shows it: its pull request awaits the human's merge. */
export interface ApprovedRun extends Run {
  projectName: string;
}

/** An open Gate with enough of its Run and Project to be listed on its own. */
export interface OpenGate extends Gate {
  runTitle: string;
  projectId: number;
  projectName: string;
}

/** The tools whose Quota Forgequor follows. */
export type QuotaVendor = "claude" | "codex";

/** What Forgequor knows of one vendor's Quota: its latest reading (null while it has none) and how old that is. */
export interface QuotaStatus {
  vendor: QuotaVendor;
  reading: QuotaReading | null;
  ageSeconds: number | null;
}

/** What a subscriber hears about live: a Step's progress, that a Run changed (state, Steps, Checks, Gates, pull request), or a new Quota Reading. */
export type RunUpdate =
  | { type: "progress"; runId: number; attemptId: number; kind: "text" | "tool" | "other" | "thinking"; summary: string }
  | { type: "changed"; runId: number }
  | { type: "quota"; vendor: QuotaVendor; reading: QuotaReading };

export type AssetKind = "sprite" | "tile" | "animation";
/** Where an Asset is: not drawn yet, being drawn, drawn and waiting for the human's verdict, approved, or rejected (to be redone in the next Iteration). */
export type AssetStatus = "pending" | "generating" | "waiting" | "approved" | "rejected";

/** The human's description of one Asset to produce. */
export interface AssetRequest {
  name: string;
  kind: AssetKind;
  description: string;
  width: number;
  height: number;
  /** The Asset fills its whole square, fully opaque (a ground tile). Off by default; any transparent pixel then fails the Asset Checks. */
  fill?: boolean;
  /** For an Animation Strip: how many frames of the chosen size sit side by side in the image. 1 for other kinds. */
  frames?: number;
  /** Existing repository images (PNG paths) to match the style of, besides those the Art Direction names. */
  references?: string[];
  /** The Asset replaces the file already at its target path. Without it, an existing file is never overwritten. */
  replace?: boolean;
}

/** One version of an Asset that reached the human: the Artist's last passing attempt of an Iteration, and the Feedback it got. */
export interface AssetVersion {
  id: number;
  iteration: number;
  attempt: number;
  feedback: string | null;
}

/** One Artist attempt at an Asset and what the Asset Checks found in it, so the human sees why the Artist tried again. */
export interface AssetAttempt {
  iteration: number;
  attempt: number;
  /** False when the Artist left nothing at the target path. */
  written: boolean;
  /** Why the Asset Checks failed this attempt; empty when it passed or wrote nothing. */
  failures: string[];
  /** Colours outside the palette in this attempt. */
  warnings: string[];
}

/** The human's verdict on one Asset. */
export interface Verdict {
  assetId: number;
  action: "approve" | "reject";
  /** Required, and non-empty, to reject. */
  feedback?: string;
}

/** A recorded verdict, as the Gate it was given at shows it. */
export interface GateVerdict {
  assetId: number;
  verdict: "approve" | "reject";
  feedback: string | null;
}

export interface Asset extends AssetRequest {
  id: number;
  fill: boolean;
  frames: number;
  references: string[];
  replace: boolean;
  /** Order in which the Artist handles the Run's Assets, from 0. */
  position: number;
  /** Where the Artist writes the final Asset, relative to the Run's worktree. */
  targetPath: string;
  status: AssetStatus;
  /** What the Asset Checks warned about in its current version (colours outside the palette). Warnings never fail an Asset. */
  warnings: string[];
  /** The versions the human saw, oldest first; the last is the current one once the Asset has been drawn. */
  versions: AssetVersion[];
  /** Every Artist attempt at the Asset that ended with a result to check, oldest first, across Iterations. */
  attempts: AssetAttempt[];
}

export type DogfoodNature = "feedback" | "idea";
export type DogfoodTarget = "workflow" | "feature" | "display" | "other";
export type DogfoodStatus = "new" | "triaged" | "dismissed";

/** A short remark the human recorded while using Forgequor itself. Not the Feedback of a Gate. */
export interface DogfoodNote {
  id: number;
  nature: DogfoodNature;
  target: DogfoodTarget;
  /** As typed. */
  text: string;
  /** The tab the human was on. */
  tab: string;
  runId: number | null;
  /** The Run's title when the note was written. */
  runTitle: string | null;
  projectId: number | null;
  /** The Project's name when the note was written. */
  projectName: string | null;
  source: string;
  status: DogfoodStatus;
  triageRef: string | null;
  createdAt: Date;
  /** Where it was written, as text: "Run #42 (title), Project name, tab runs". */
  origin: string;
}

/** What the human gives for a Dogfood Note; the Forge core attaches the rest. */
export interface DogfoodNoteInput {
  nature: string;
  target: string;
  text: string;
  /** The tab the human is on. */
  tab: string;
  /** The Run in view, when there is one; its Project is attached with it. */
  runId?: number;
  /** The Project in view, when there is one and no Run. */
  projectId?: number;
}

export interface DogfoodNoteFilter {
  status?: string;
  nature?: string;
  target?: string;
}

export interface DogfoodNoteList {
  /** Newest first. */
  notes: DogfoodNote[];
  /** How many notes are `new`, whatever the filter. */
  newCount: number;
}

/** A Dogfood Export: the Markdown file written for a selection of notes, and the same content for download. */
export interface DogfoodExport {
  /** `export_forgequor_<date>_<time>.md` */
  fileName: string;
  /** Where it was written. */
  path: string;
  /** The whole Markdown document. */
  content: string;
}
