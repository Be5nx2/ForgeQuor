// What the New Run screen tells the human before launching, as plain functions: the Steps a Workflow will run, which of
// them need the human (the Gates), who does each, and what the Quota says. No DOM and no Vue, so the root tests can load it.
import { parse } from "yaml";
import type { GateKind, ReviewMode, WorkflowOption } from "../../src/forge/types.js";
import { gateLabel } from "./runsHome.js";

/** One line of "What will happen". */
export interface PreviewRow {
  id: string;
  label: string;
  /** The Runner that does it ("duo" for a duo Review); null for a Step nobody drives with a Runner, and for a Gate. */
  runner: string | null;
  /** True for a Gate or a Conversation: the Run stops and waits for the human. */
  human: boolean;
  /** Only runs when the Run was given Assets (the Step's `when`). */
  conditional: boolean;
  /** The Gate kind a Gate or Conversation Step opens; null for the others. */
  gate: GateKind | null;
}

export interface Preview {
  rows: PreviewRow[];
  /** How many Steps will need the human. */
  gates: number;
  /** Of those, how many only happen when the Run orders Assets. */
  conditionalGates: number;
}

/** "spec-writer" is "Spec Writer". */
const title = (name: string) => name.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/** The Gate kind each Gate Step declares, read from the Workflow's YAML (the Step summaries do not carry it). */
function gateKinds(yaml: string): Map<string, GateKind> {
  const kinds = new Map<string, GateKind>();
  try {
    const steps = (parse(yaml) as { steps?: unknown })?.steps;
    if (!Array.isArray(steps)) return kinds;
    for (const s of steps) if (s && typeof s === "object" && typeof (s as any).id === "string" && typeof (s as any).gate === "string") kinds.set((s as any).id, (s as any).gate);
  } catch {
    // A YAML that does not parse has no Steps either: the preview is empty.
  }
  return kinds;
}

/**
 * The Steps a Workflow will run, in its order, with who does each and which ones wait for the human.
 * `runnerOf` answers the Runner a seat works through (the Team's, or what the human set for this Run).
 */
export function previewOf(workflow: Pick<WorkflowOption, "steps" | "yaml">, review: ReviewMode, runnerOf: (seat: string) => string | null): Preview {
  const kinds = gateKinds(workflow.yaml);
  const rows: PreviewRow[] = workflow.steps.map((s) => {
    const conditional = s.when !== null;
    switch (s.type) {
      case "gate":
        return { id: s.id, label: kinds.has(s.id) ? gateLabel(kinds.get(s.id)!) : "Gate", runner: null, human: true, conditional, gate: kinds.get(s.id) ?? null };
      case "conversation":
        return { id: s.id, label: title(s.agent ?? s.id), runner: s.agent ? runnerOf(s.agent) : null, human: true, conditional, gate: "conversation" };
      case "artist":
        return { id: s.id, label: "Artist", runner: runnerOf("artist"), human: false, conditional, gate: null };
      case "review":
        return { id: s.id, label: "Review", runner: review === "duo" ? "duo" : runnerOf("reviewer-a"), human: false, conditional, gate: null };
      case "checks":
        return { id: s.id, label: "Checks", runner: null, human: false, conditional, gate: null };
      case "publish":
        return { id: s.id, label: "Pull request", runner: null, human: false, conditional, gate: null };
      default:
        return { id: s.id, label: title(s.agent ?? s.id), runner: s.agent ? runnerOf(s.agent) : null, human: false, conditional, gate: null };
    }
  });
  const waiting = rows.filter((r) => r.human);
  return { rows, gates: waiting.length, conditionalGates: waiting.filter((r) => r.conditional).length };
}

/** "3 Gates will need you", "up to 3 Gates will need you" when some only happen with Assets, "No Gate will need you". */
export function gatesSentence(p: Preview): string {
  if (!p.gates) return "No Gate will need you.";
  const n = `${p.gates} Gate${p.gates > 1 ? "s" : ""}`;
  return `${p.conditionalGates ? "Up to " + n : n} will need you.`;
}

/**
 * The Base branch to send at launch: the one picked, unless it is the Project's default branch (or nothing is known yet),
 * which is sent as nothing so that the Run follows the default branch as it is when it starts.
 */
export function baseBranchToSend(picked: string, defaultBranch: string): string | undefined {
  return picked && picked !== defaultBranch ? picked : undefined;
}

/** The part of a Quota status the hint reads (the API's, with its dates as strings). */
export interface QuotaFigures {
  vendor: string;
  reading: { fiveHour: { percentUsed: number | null }; weekly: { percentUsed: number | null }; exhausted: boolean } | null;
}

const VENDORS = ["claude", "codex"] as const;
const vendorName = (v: string) => title(v);
/** How much of its Quota a vendor has used: the fuller of its two windows, null when neither is known. */
function usedPercent(s: QuotaFigures | undefined): number | null {
  const r = s?.reading;
  if (!r) return null;
  const known = [r.fiveHour.percentUsed, r.weekly.percentUsed].filter((p): p is number => p !== null);
  return known.length ? Math.max(...known) : r.exhausted ? 100 : null;
}

/**
 * The Quota hint: shown only when both vendors have been read. It says whether there is room or one is used up,
 * and for a duo Review that both Runners spend Quota.
 */
export function quotaHint(statuses: QuotaFigures[]): string | null {
  const byVendor = VENDORS.map((v) => ({ v, status: statuses.find((s) => s.vendor === v) }));
  const used = byVendor.map((b) => usedPercent(b.status));
  if (used.some((u) => u === null)) return null;
  const figures = byVendor.map((b, i) => `${vendorName(b.v)} ${Math.round(used[i]!)}% used`).join(", ");
  const spent = byVendor.filter((b) => b.status!.reading!.exhausted).map((b) => vendorName(b.v));
  if (spent.length) return `${spent.join(" and ")}'s Quota is used up: ${figures}.`;
  return `Both Quotas have room: ${figures}.`;
}

/**
 * Wraps the launch so that only one is under way at a time: a click or Enter while one waits for its answer sends
 * nothing and answers undefined. `onPending` hears when a launch starts (true) and when it answers or fails (false).
 */
export function oneAtATime<T>(launch: () => Promise<T>, onPending: (pending: boolean) => void = () => {}): () => Promise<T | undefined> {
  let pending = false;
  return async () => {
    if (pending) return undefined;
    pending = true;
    onPending(true);
    try {
      return await launch();
    } finally {
      pending = false;
      onPending(false);
    }
  };
}

/**
 * The background half of a page that reads a Project (pol-09): the page shows what the clone holds at once, then asks
 * for a refresh and reads again only when it changed something. A failed refresh leaves what is shown as it is.
 */
export async function freshen(refresh: () => Promise<{ changed: boolean }>, reread: () => Promise<void>): Promise<void> {
  try {
    if ((await refresh()).changed) await reread();
  } catch (e) {
    // What is shown stays; a background refresh is never worth an error on the page.
    console.warn("Background refresh failed:", e);
  }
}

/** The branches a combine Run squashes, in order: a picked branch goes last, an unpicked one leaves the others in place. */
export function toggleBranch(picked: string[], branch: string): string[] {
  return picked.includes(branch) ? picked.filter((b) => b !== branch) : [...picked, branch];
}

/** Moves `branch` one place earlier (-1) or later (1) in the order the combine Run applies them. */
export function moveBranch(picked: string[], branch: string, by: -1 | 1): string[] {
  const at = picked.indexOf(branch);
  const to = at + by;
  if (at < 0 || to < 0 || to >= picked.length) return picked;
  const next = [...picked];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}

/** Why a combine Run cannot start with these branches yet; null when it can. */
export function combineProblem(picked: string[]): string | null {
  return picked.length < 2 ? "Pick at least 2 branches to combine." : null;
}
