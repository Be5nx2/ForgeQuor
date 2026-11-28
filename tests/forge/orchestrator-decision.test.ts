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

  it("reads an answer to the Griller and a confirmation, and wants the message of an answer", () => {
    const chat = ["answer", "confirm"] as const;
    expect(parseDecision('{"action":"answer","message":" 1. Yes. ","reasoning":"Recommended."}', chat)).toEqual({ action: "answer", message: "1. Yes.", reasoning: "Recommended." });
    expect(parseDecision('{"action":"confirm","reasoning":"It is complete."}', chat)).toEqual({ action: "confirm", reasoning: "It is complete." });
    expect(parseDecision('{"action":"answer","reasoning":"Recommended."}', chat)).toEqual({ problem: expect.stringMatching(/message/) });
    expect(parseDecision('{"action":"confirm","reasoning":"Done."}', ["answer"])).toEqual({ problem: expect.stringMatching(/does not offer/) });
  });

  it("offers a Conversation Gate's answering and confirming, and a spec Gate's approving and rejecting, never abandoning", () => {
    expect(delegableActions({ actions: ["answer", "confirm", "abandon"], redo: null })).toEqual(["answer", "confirm"]);
    expect(delegableActions({ actions: ["approve", "reject", "abandon"], redo: null })).toEqual(["approve", "reject"]);
  });

  it("never accepts abandoning, and only what the Gate offers", () => {
    expect(parseDecision('{"action":"abandon","reasoning":"Hopeless."}', offered)).toEqual({ problem: expect.stringMatching(/not yours to decide/) });
    expect(parseDecision('{"action":"reject","feedback":"x","reasoning":"y"}', ["approve"])).toEqual({ problem: expect.stringMatching(/does not offer/) });
  });

  it("offers a final Gate's approving and rejecting, and not abandoning, which the Gate itself still allows the human", () => {
    expect(finalGate.actions).toContain("abandon");
    expect(delegableActions({ actions: finalGate.actions, redo: null })).toEqual(["approve", "reject"]);
  });

  it("has the final Gate validate a delegated rejection like a human's", async () => {
    await expect(finalGate.decide({} as Gate, { action: "reject" })).rejects.toThrow(/Feedback/);
  });
});

describe("the Orchestrator's decision at an Escalation", () => {
  const retryAndBack = ["retry", "go_back"] as const;
  const steps = ["developer", "checks"];

  it("offers retrying, and going back only when an earlier Step is done, never abandoning", () => {
    expect(delegableActions({ actions: ["abandon"], redo: { goBack: [] } })).toEqual(["retry"]);
    expect(delegableActions({ actions: ["abandon"], redo: { goBack: [{ stepId: "developer", type: "agent", detail: "developer" }] } })).toEqual(["retry", "go_back"]);
  });

  it("reads a retry with or without Feedback, and a go back with its Step and Feedback", () => {
    expect(parseDecision('{"action":"retry","reasoning":"Transient."}', retryAndBack, steps)).toEqual({ action: "retry", reasoning: "Transient." });
    expect(parseDecision('{"action":"retry","feedback":" Slower. ","reasoning":"Transient."}', retryAndBack, steps)).toEqual({ action: "retry", feedback: "Slower.", reasoning: "Transient." });
    expect(parseDecision('{"action":"go_back","target":"developer","feedback":"Redo.","reasoning":"Wrong."}', retryAndBack, steps)).toEqual({ action: "go_back", target: "developer", feedback: "Redo.", reasoning: "Wrong." });
  });

  it.each([
    ["a go back with no Step", '{"action":"go_back","feedback":"Redo.","reasoning":"Wrong."}'],
    ["a go back to a Step it cannot go back to", '{"action":"go_back","target":"review","feedback":"Redo.","reasoning":"Wrong."}'],
    ["a go back with no Feedback", '{"action":"go_back","target":"developer","reasoning":"Wrong."}'],
    ["an approval, which an Escalation does not offer", '{"action":"approve","reasoning":"Fine."}'],
    ["abandoning", '{"action":"abandon","reasoning":"Hopeless."}'],
  ])("refuses %s", (_what, answer) => {
    expect(parseDecision(answer, retryAndBack, steps)).toEqual({ problem: expect.any(String) });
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
    expect(delegates(on, "escalation")).toBe(true);
    expect(delegates({ ...on, keepHuman: ["escalation"] }, "escalation")).toBe(false);
    expect(delegates(on, "conversation")).toBe(true);
    expect(delegates(on, "spec")).toBe(true);
    expect(delegates({ ...on, keepHuman: ["spec"] }, "spec")).toBe(false);
    expect(delegates(on, "asset")).toBe(true);
    expect(delegates(on, "review")).toBe(true);
    expect(delegates({ ...on, keepHuman: ["asset"] }, "asset")).toBe(false);
  });
});

describe("the Orchestrator's decision at an Asset Gate", () => {
  const judging = ["judge"] as const;
  const ids = [1, 2];
  const answer = (verdicts: unknown, extra = "") => `{"action":"judge","verdicts":${JSON.stringify(verdicts)},"reasoning":"Looked at both."${extra}}`;

  it("offers judging, and not abandoning, which the Gate itself still allows the human", () => {
    expect(delegableActions({ actions: ["judge", "abandon"], redo: null })).toEqual(["judge"]);
  });

  it("reads a verdict for every pending Asset, with Feedback for each rejection", () => {
    const given = parseDecision(answer([{ assetId: 1, action: "approve" }, { assetId: 2, action: "reject", feedback: " Too dark. " }]), judging, [], ids);
    expect(given).toEqual({ action: "judge", verdicts: [{ assetId: 1, action: "approve" }, { assetId: 2, action: "reject", feedback: "Too dark." }], reasoning: "Looked at both." });
  });

  it.each([
    ["a missing Asset", [{ assetId: 1, action: "approve" }], /Asset 2/],
    ["an Asset twice", [{ assetId: 1, action: "approve" }, { assetId: 1, action: "approve" }, { assetId: 2, action: "approve" }], /more than one/],
    ["an unknown Asset", [{ assetId: 1, action: "approve" }, { assetId: 2, action: "approve" }, { assetId: 9, action: "approve" }], /Asset 9/],
    ["a rejection without Feedback", [{ assetId: 1, action: "approve" }, { assetId: 2, action: "reject" }], /feedback/],
    ["a verdict that is neither", [{ assetId: 1, action: "approve" }, { assetId: 2, action: "maybe" }], /"approve" or "reject"/],
  ])("refuses %s, saying what is wrong", (_what, verdicts, problem) => {
    expect(parseDecision(answer(verdicts), judging, [], ids)).toEqual({ problem: expect.stringMatching(problem) });
  });

  it("refuses verdicts that are not a list, and a judgement with no reasoning", () => {
    expect(parseDecision('{"action":"judge","verdicts":"all fine","reasoning":"Fine."}', judging, [], ids)).toEqual({ problem: expect.any(String) });
    expect(parseDecision('{"action":"judge","verdicts":[{"assetId":1,"action":"approve"},{"assetId":2,"action":"approve"}]}', judging, [], ids)).toEqual({ problem: expect.stringMatching(/reasoning/) });
  });

  it("never accepts abandoning", () => {
    expect(parseDecision('{"action":"abandon","reasoning":"Ugly."}', judging, [], ids)).toEqual({ problem: expect.stringMatching(/not yours to decide/) });
  });
});
