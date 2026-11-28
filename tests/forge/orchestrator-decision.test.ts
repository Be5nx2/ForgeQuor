import { describe, expect, it } from "vitest";
import { delegates, parseAutopilot } from "../../src/forge/autopilot.js";
import { delegableActions, parseDecision } from "../../src/forge/orchestrator.js";
import { finalGate } from "../../src/forge/gates.js";
import type { AutopilotSettings, Gate } from "../../src/forge/types.js";

const offered = ["approve", "reject"] as const;

describe("the Orchestrator's decision", () => {
  it("reads an approval, a rejection with Feedback, and a hand-back, alone or in a code fence", () => {
    expect(parseDecision('{"action":"approve","reasoning":"Fine."}', offered)).toEqual({ action: "approve", reasoning: "Fine." });
    expect(parseDecision('```json\n{"action":"reject","feedback":" Test it. ","reasoning":"Untested."}\n```', offered)).toEqual({ action: "reject", feedback: "Test it.", reasoning: "Untested." });
    expect(parseDecision('{"action":"hand_back","reason":"no_recommendation","recommendation":"Ask the human."}', offered)).toEqual({ action: "hand_back", reason: "no_recommendation", recommendation: "Ask the human." });
  });

  it.each([
    ["prose", "Looks fine to me."],
    ["a list", "[1]"],
    ["no reasoning", '{"action":"approve"}'],
    ["a rejection without Feedback", '{"action":"reject","reasoning":"No."}'],
    ["an unknown action", '{"action":"merge","reasoning":"Ship it."}'],
    ["a hand-back without a recommendation", '{"action":"hand_back","reason":"no_recommendation"}'],
    ["a hand-back with an unknown reason", '{"action":"hand_back","reason":"tired","recommendation":"Rest."}'],
  ])("refuses %s, saying what is wrong", (_what, answer) => {
    expect(parseDecision(answer, offered)).toEqual({ problem: expect.any(String) });
  });

  it("never accepts abandoning, and only what the Gate offers", () => {
    expect(parseDecision('{"action":"abandon","reasoning":"Hopeless."}', offered)).toEqual({ problem: expect.stringMatching(/not yours to decide/) });
    expect(parseDecision('{"action":"reject","feedback":"x","reasoning":"y"}', ["approve"])).toEqual({ problem: expect.stringMatching(/does not offer/) });
  });

  it("offers a final Gate's approving and rejecting, and not abandoning, which the Gate itself still allows the human", () => {
    expect(finalGate.actions).toContain("abandon");
    expect(delegableActions(finalGate)).toEqual(["approve", "reject"]);
  });

  it("has the final Gate validate a delegated rejection like a human's", async () => {
    await expect(finalGate.decide({} as Gate, { action: "reject" })).rejects.toThrow(/Feedback/);
  });
});

describe("the Autopilot settings of a launch", () => {
  const kinds = ["final", "spec", "asset"];

  it("is off unless asked for, and when switched off", () => {
    expect(parseAutopilot(undefined, kinds)).toBeNull();
    expect(parseAutopilot({ enabled: false, directives: "x" }, kinds)).toBeNull();
  });

  it("fills in the defaults: no Directives, nothing kept, 3 rejections, 6 turns", () => {
    expect(parseAutopilot({ enabled: true }, kinds)).toEqual({ directives: "", keepHuman: [], maxRejections: 3, maxTurns: 6 });
  });

  it("keeps what it is given, tidied", () => {
    expect(parseAutopilot({ enabled: true, directives: "  Be brief.  ", keepHuman: ["spec", "spec"], maxRejections: 1, maxTurns: 2 }, kinds)).toEqual({ directives: "Be brief.", keepHuman: ["spec"], maxRejections: 1, maxTurns: 2 });
  });

  it.each([["a flag instead of an object", true], ["no `enabled`", {}], ["an unknown kind", { enabled: true, keepHuman: ["party"] }], ["a zero cap", { enabled: true, maxRejections: 0 }], ["a fractional cap", { enabled: true, maxTurns: 2.5 }]])("refuses %s", (_what, given) => {
    expect(() => parseAutopilot(given, kinds)).toThrow();
  });

  it("delegates a Gate only when the Run is on Autopilot, the kind is one Autopilot answers and the human did not keep it", () => {
    const on: AutopilotSettings = { directives: "", keepHuman: [], maxRejections: 3, maxTurns: 6 };
    expect(delegates(on, "final")).toBe(true);
    expect(delegates({ ...on, keepHuman: ["final"] }, "final")).toBe(false);
    expect(delegates(null, "final")).toBe(false);
    expect(delegates(on, "escalation")).toBe(false);
  });
});
