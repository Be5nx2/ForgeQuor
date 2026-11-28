import { describe, expect, it } from "vitest";
import { autopilotBadge, autopilotMeta, canTakeOver, autopilotPayload, capsProblem, delegationOf, delegationSentence, handBackText, newAutopilotForm, signature } from "../../web/src/autopilot.js";
import { previewOf } from "../../web/src/newRun.js";
import type { WorkflowOption } from "../../src/forge/types.js";

const bugfix = {
  steps: [
    { id: "developer", type: "agent", agent: "bugfixer", when: null },
    { id: "review", type: "review", agent: null, when: null },
    { id: "final", type: "gate", agent: null, when: null },
  ],
  yaml: "steps:\n  - id: final\n    type: gate\n    gate: final\n",
} as unknown as Pick<WorkflowOption, "steps" | "yaml">;
const feature = {
  steps: [
    { id: "grill", type: "conversation", agent: "griller", when: null },
    { id: "spec", type: "gate", agent: null, when: null },
    { id: "final", type: "gate", agent: null, when: null },
  ],
  yaml: "steps:\n  - id: spec\n    type: gate\n    gate: spec\n  - id: final\n    type: gate\n    gate: final\n",
} as unknown as Pick<WorkflowOption, "steps" | "yaml">;
const rows = (w: Pick<WorkflowOption, "steps" | "yaml">) => previewOf(w, "solo", () => "claude").rows;

describe("the Autopilot part of New Run", () => {
  it("is off by default and sends nothing then", () => {
    const form = newAutopilotForm();
    expect(form.enabled).toBe(false);
    expect(autopilotPayload(form)).toBeUndefined();
  });

  it("sends the Directives, the kept Gate kinds and the caps once on", () => {
    const form = { ...newAutopilotForm(), enabled: true, directives: "  Keep it small. ", keepHuman: ["spec" as const], maxRejections: 2 };
    expect(autopilotPayload(form)).toEqual({ enabled: true, directives: "Keep it small.", keepHuman: ["spec"], maxRejections: 2, maxTurns: 6 });
  });

  it("refuses caps that are not whole numbers of at least 1", () => {
    expect(capsProblem(newAutopilotForm())).toBeNull();
    expect(capsProblem({ ...newAutopilotForm(), maxRejections: 0 })).toMatch(/Rejections/);
    expect(capsProblem({ ...newAutopilotForm(), maxTurns: 1.5 })).toMatch(/turns/);
  });

  it("shows the final Gate of a bugfix as the Orchestrator's, and the others as the human's", () => {
    const form = { ...newAutopilotForm(), enabled: true };
    expect(delegationOf(rows(bugfix), form)).toEqual([{ id: "final", label: "Final Gate", answeredBy: "orchestrator", why: null }]);
    expect(delegationSentence(delegationOf(rows(bugfix), form))).toBe("The Orchestrator will answer 1 Gate.");
    expect(delegationOf(rows(feature), form).map((r) => [r.label, r.answeredBy, r.why])).toEqual([
      ["Conversation Gate", "you", "not delegated yet"],
      ["Spec Gate", "you", "not delegated yet"],
      ["Final Gate", "orchestrator", null],
    ]);
  });

  it("keeps a Gate kind the human ticked, and says so", () => {
    const form = { ...newAutopilotForm(), enabled: true, keepHuman: ["final" as const] };
    const delegation = delegationOf(rows(bugfix), form);
    expect(delegation).toEqual([{ id: "final", label: "Final Gate", answeredBy: "you", why: "kept for you" }]);
    expect(delegationSentence(delegation)).toBe("The Orchestrator will answer no Gate.");
  });

  it("says no Gate is delegated while Autopilot is off", () => {
    expect(delegationOf(rows(bugfix), newAutopilotForm()).every((r) => r.answeredBy === "you" && r.why === null)).toBe(true);
  });
});

describe("what a Run shows of Autopilot", () => {
  it("badges only a Run on Autopilot", () => {
    expect(autopilotBadge({ autopilot: { directives: "", keepHuman: [], maxRejections: 3, maxTurns: 6 } })).toBe("Autopilot");
    expect(autopilotBadge({ autopilot: null })).toBeNull();
  });

  it("offers Take over only on a Run on Autopilot that is not over", () => {
    const on = { directives: "", keepHuman: [], maxRejections: 3, maxTurns: 6 };
    expect(canTakeOver({ autopilot: on, state: "waiting" })).toBe(true);
    expect(canTakeOver({ autopilot: on, state: "running" })).toBe(true);
    expect(canTakeOver({ autopilot: on, state: "abandoned" })).toBe(false);
    expect(canTakeOver({ autopilot: on, state: "merged" })).toBe(false);
    expect(canTakeOver({ autopilot: null, state: "waiting" })).toBe(false);
  });

  it("says whether Autopilot is on, ended by a Take over, or was never there", () => {
    const on = { directives: "", keepHuman: [], maxRejections: 3, maxTurns: 6 };
    expect(autopilotMeta({ autopilot: on, takenOverAt: null })).toBe("on");
    expect(autopilotMeta({ autopilot: null, takenOverAt: null })).toBeNull();
    expect(autopilotMeta({ autopilot: null, takenOverAt: new Date("2026-11-28T10:00:00Z") })).toMatch(/^ended, taken over /);
  });

  it("signs a decision with who made it", () => {
    expect(signature({ decidedBy: "orchestrator" })).toBe("Orchestrator");
    expect(signature({ decidedBy: "human" })).toBe("You");
  });

  it("tells a Gate handed back why and what the Orchestrator recommends", () => {
    expect(handBackText({ handedBack: null })).toBeNull();
    expect(handBackText({ handedBack: { reason: "cap_reached", recommendation: "Reject again: no test." } })).toEqual({ headline: "The Orchestrator gave this Gate back to you: a cap was reached.", recommendation: "Reject again: no test." });
  });
});
