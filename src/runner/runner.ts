/**
 * A Step that keeps or resumes a conversation, for the Steps that talk with the human over several turns (the Griller).
 * `start` begins a session whose id the result carries; `resume` continues the one with that id, the prompt being the next
 * message in it. A Runner that cannot keep sessions refuses the request (the Step fails).
 */
export type SessionRequest = { start: true } | { resume: string };

/** One Step handed to a Runner. */
export interface StepRequest {
  /** The Agent's standing instructions (appended to the Runner's system prompt). */
  instructions: string;
  /** What to do in this Step. */
  prompt: string;
  /** Directory the Agent works in (the Run's worktree). */
  cwd: string;
  model?: string;
  /** The Runner's own effort level for this Step; absent leaves the CLI's default. */
  effort?: string;
  /** Images to show the Agent with the prompt (absolute paths), for Runners that can take them (Codex); others ignore them. */
  images?: string[];
  /**
   * The Step must not change the worktree. Codex then runs in its read-only sandbox; Claude Code keeps its permissions
   * (ADR 0005), so for it the engine's after-Step check is what enforces it.
   */
  readonly?: boolean;
  /** Keeps or resumes a session; absent for the Steps that run in a fresh, forgotten one. */
  session?: SessionRequest;
  /** Aborting it kills the Runner's process and everything it started; the Step then ends as a failure. */
  signal?: AbortSignal;
}

/**
 * One progress event. `raw` is the Runner's own output line, kept verbatim for the Step attempt's log;
 * when one line yields several events only the first carries it (the others have ""), so joining `raw` rebuilds the log.
 */
export interface RunnerEvent {
  kind: "text" | "tool" | "other";
  summary: string;
  raw: string;
  /** The model and effort the Runner says the Step works with, on the event that tells it; each absent when it does not say. */
  used?: UsedSettings;
}

/** What a Runner reports working with, as it names them (`claude-sonnet-4-6`, `high`), never guessed. */
export interface UsedSettings {
  model?: string;
  effort?: string;
}

/**
 * What one Step attempt used of its Runner. Input excludes cached tokens (Claude Code's meaning). `costUsd` is the
 * Runner's own API-equivalent figure, null when it states none (Codex) or the attempt was killed before its total;
 * `partial` says the counts were summed from the messages of such an attempt, output being then a lower bound.
 */
export interface Consumption {
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  costUsd: number | null;
  partial: boolean;
}

/** One rolling window of a Quota: how much is used and when it reopens; each is null when the Runner did not say. */
export interface QuotaWindow {
  percentUsed: number | null;
  resetsAt: Date | null;
}

/**
 * What a Runner last said about its Quota: the five-hour and weekly windows, whether it is used up, and when this was read.
 * A reading that knows nothing (both windows empty, not exhausted) is "unknown".
 */
export interface QuotaReading {
  fiveHour: QuotaWindow;
  weekly: QuotaWindow;
  exhausted: boolean;
  readAt: Date;
}

export type StepResult = (
  /** `files` are the files the Runner itself produced outside the worktree (Codex's generated images), as absolute paths in creation order; empty for Runners that produce none. */
  | { status: "succeeded"; summary: string; files?: string[]; /** The session the Step ran in, when it asked for one. */ sessionId?: string }
  /** `sessionLost` says the failure is that the Runner no longer has the session a `resume` named. */
  | { status: "failed"; error: string; sessionLost?: true }
  /** The Runner's Quota is used up; `resetsAt` is null when the Runner did not say when. */
  | { status: "quota_exhausted"; resetsAt: Date | null }
) & {
  /** What the Step's own output said about the Quota, when it said something (often partial). */
  quota?: QuotaReading;
  /** What the Step used, when its output had anything to count. */
  consumption?: Consumption;
};

/** The seam between Forge core and an AI tool (Claude Code, Codex). */
export interface Runner {
  /** Runs one Step in a fresh session (or the one it asks to keep or resume), reporting progress as it goes. Never rejects: failures are results. */
  run(step: StepRequest, onEvent: (event: RunnerEvent) => void): Promise<StepResult>;
  /**
   * Reads the Quota on demand, at no cost to it, for the Runners that can. A reading it cannot make sense of is an
   * unknown reading; nothing means the Runner could not be asked. Never rejects.
   */
  readQuota?(): Promise<QuotaReading | null>;
}
