// What the New Run form and the Run screens say about Autopilot, as plain functions: the launch settings, which Gates
// are delegated, who signed a decision. No DOM and no Vue, so the root tests can load it.
import { DEFAULT_MAX_REJECTIONS, DEFAULT_MAX_TURNS, delegates, type AutopilotInput } from "../../src/forge/autopilot.js";
import type { AutopilotSettings, Gate, GateKind, HandBackReason, Run } from "../../src/forge/types.js";
import type { PreviewRow } from "./newRun.js";
import { gateLabel } from "./runsHome.js";

/** The Autopilot part of the New Run form. */
export interface AutopilotForm {
  enabled: boolean;
  directives: string;
  keepHuman: GateKind[];
  maxRejections: number;
  maxTurns: number;
}

/** Autopilot is off by default: no Run is ever delegated by accident. */
export const newAutopilotForm = (): AutopilotForm => ({ enabled: false, directives: "", keepHuman: [], maxRejections: DEFAULT_MAX_REJECTIONS, maxTurns: DEFAULT_MAX_TURNS });

/** The Gate kinds the human can keep for themself. */
export const KEEPABLE_KINDS: readonly GateKind[] = ["conversation", "spec", "asset", "review", "final", "escalation"];

/** Why the caps cannot be used, or null. */
export function capsProblem(form: AutopilotForm): string | null {
  for (const [label, value] of [["Rejections per Gate", form.maxRejections], ["Conversation turns", form.maxTurns]] as const) {
    if (!Number.isInteger(value) || value < 1) return `${label} must be a whole number of at least 1.`;
  }
  return null;
}

/** What `POST /api/runs` is given for the form; nothing when Autopilot is off. */
export function autopilotPayload(form: AutopilotForm): AutopilotInput | undefined {
  if (!form.enabled) return undefined;
  return { enabled: true, directives: form.directives.trim() || undefined, keepHuman: form.keepHuman, maxRejections: form.maxRejections, maxTurns: form.maxTurns };
}

/** One Gate of the Workflow and who will answer it. */
export interface DelegationRow {
  id: string;
  label: string;
  answeredBy: "orchestrator" | "you";
  /** Why it is the human's, when it is. */
  why: string | null;
}

/** Which Gates of the previewed Workflow the Orchestrator will answer, and which wait for the human (with why). */
export function delegationOf(rows: PreviewRow[], form: AutopilotForm): DelegationRow[] {
  const settings: AutopilotSettings | null = form.enabled ? { directives: "", keepHuman: form.keepHuman, maxRejections: form.maxRejections, maxTurns: form.maxTurns } : null;
  return rows
    .filter((r) => r.human)
    .map((r) => {
      const kind = r.gate;
      const label = kind ? gateLabel(kind) : r.label;
      if (!kind || !delegates(settings, kind)) {
        const why = !form.enabled ? null : kind && form.keepHuman.includes(kind) ? "kept for you" : "not delegated yet";
        return { id: r.id, label, answeredBy: "you", why };
      }
      return { id: r.id, label, answeredBy: "orchestrator", why: null };
    });
}

/** "The Orchestrator will answer 1 Gate; 2 wait for you." */
export function delegationSentence(rows: DelegationRow[]): string {
  const mine = rows.filter((r) => r.answeredBy === "you").length;
  const theirs = rows.length - mine;
  const plural = (n: number) => `${n} Gate${n === 1 ? "" : "s"}`;
  if (!theirs) return "The Orchestrator will answer no Gate.";
  return `The Orchestrator will answer ${plural(theirs)}${mine ? `; ${mine} will wait for you` : ""}.`;
}

/** The badge of the Runs list: only a Run on Autopilot has one. */
export const autopilotBadge = (run: Pick<Run, "autopilot">): string | null => (run.autopilot ? "Autopilot" : null);

const OVER = ["merged", "closed", "abandoned"];

/** Whether the Run detail offers Take over: only while the Run is on Autopilot and not over. */
export const canTakeOver = (run: Pick<Run, "autopilot" | "state">): boolean => !!run.autopilot && !OVER.includes(run.state);

/** What the Run detail says of Autopilot beside the Run's other facts; null for a Run that never had it. */
export function autopilotMeta(run: { autopilot: AutopilotSettings | null; takenOverAt: Date | string | null }): string | null {
  if (run.autopilot) return "on";
  return run.takenOverAt ? `ended, taken over ${new Date(run.takenOverAt).toLocaleString()}` : null;
}

/** Who signed a decided Gate, as the history shows it. */
export const signature = (gate: Pick<Gate, "decidedBy">): string => (gate.decidedBy === "orchestrator" ? "Orchestrator" : "You");

const REASONS: Record<HandBackReason, string> = {
  no_recommendation: "it has no logical recommendation",
  cap_reached: "a cap was reached",
  invalid_decision: "its decision was invalid",
  failed: "it failed",
  abandon_suggested: "it thinks the Run should be abandoned",
};

/** What an open Gate the Orchestrator gave back says to the human; null for any other Gate. */
export function handBackText(gate: Pick<Gate, "handedBack">): { headline: string; recommendation: string | null } | null {
  if (!gate.handedBack) return null;
  return { headline: `The Orchestrator gave this Gate back to you: ${REASONS[gate.handedBack.reason]}.`, recommendation: gate.handedBack.recommendation };
}
