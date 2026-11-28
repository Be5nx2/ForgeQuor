import { InvalidAutopilotError } from "./errors.js";
import type { AutopilotSettings, GateKind } from "./types.js";

// What a Run's Autopilot settings are and mean, with no Node dependency: the New Run form uses it too.

/** The Gate kinds an Orchestrator answers so far. The others wait for the human whatever the Run's settings say. */
export const DELEGATED_KINDS: readonly GateKind[] = ["conversation", "spec", "asset", "review", "final", "escalation"];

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
